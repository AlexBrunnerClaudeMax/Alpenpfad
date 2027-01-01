/* Fotos wie bei Maps: Männchen antippen (oder auf die Karte ziehen), Ort antippen, Bilder ansehen.
   Alle Quellen sind offiziell und frei nutzbar, Urheber und Lizenz werden immer angezeigt:
   - Panoramax: freie Strassen- und 360°-Fotos (blaue Linien)
   - Wikimedia Commons: Fotos von Leuten, 360°-Panoramen und Drohnenbilder (Punkte)
   - Wikipedia (de, fr, it, en) und Wikidata (P18): Titelbilder von Gipfeln, Seen, Hütten und Orten
   - Mapillary: Strassenbilder, nur mit eigenem Zugangsschlüssel (grüne Linien)
   - Google Street View: in der App nur mit eigenem Google-Schlüssel (offizielle Maps Embed API),
     sonst als Link zu Google Maps. Bilder von Google werden nie kopiert. */
(function () {
  'use strict';
  const AP = window.AP;
  const PMX = 'https://api.panoramax.xyz/api';
  const CMS = 'https://commons.wikimedia.org/w/api.php';
  const MLY = 'https://graph.mapillary.com';
  const S = (AP.street = { on: false, cur: null, list: [] });
  const SRC = 'pmx', L_SEQ = 'pmx-seq', L_PIC = 'pmx-pic';
  const C_SRC = 'cmx', L_CSP = 'cmx-sp', L_CPT = 'cmx-pt';
  const M_SRC = 'mly', L_MSEQ = 'mly-seq', L_MIMG = 'mly-img';
  const COL = (S.COL = { street: '#1E88E5', 360: '#8E24AA', drone: '#00897B', foto: '#FB8C00', wide: '#F4511E', mly: '#05CB63' });
  const LABEL = { street: 'Strasse', 360: '360°', drone: 'Drohne', foto: 'Foto', wide: 'Panorama', google: 'Google' };
  S.gKey = () => String(AP.store.get('gKey', '') || '').trim();
  S.mKey = () => String(AP.store.get('mlyKey', '') || '').trim();
  const gmaps = (ll, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll[1].toFixed(6)},${ll[0].toFixed(6)}${Number.isFinite(h) ? '&heading=' + Math.round(h) : ''}`;
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const fmtD = (d) => (d < 950 ? Math.max(10, Math.round(d / 10) * 10) + ' m' : AP.fmtKm(d / 1000));
  const byScore = (a, b) => a.sc - b.sc;
  // Reihenfolge: Qualität (Wikipedia-Titelbild, ausgezeichnete Bilder, Querformat, hohe Auflösung), Bildart und Nähe
  // Nützt das Bild jemandem, der dort wandert oder fährt? Gipfel, Hütten, Wege, Seen und Aussicht zuerst.
  // Blumen, Tiere, Schilder, Leute, Fahrzeuge und Innenräume sagen nichts über die Tour
  const RXGUT = /\b(gipfel|summit|peak|sommet|cima|piz|horn|\w+horn|\w*stock|\w*spitz|\w*hütte|\w*huette|hut|cabane|rifugio|capanna|\w*see|lake|lac|lago|\w*gletscher|glacier|panorama|aussicht\w*|view|blick|vue|vista|\w*wanderweg|\w*weg|trail|path|hiking|randonn\w+|sentiero|\w*grat|ridge|pass|col|\w*alp|alpen|alps|alpes|landscape|landschaft|paysage|valley|tal|\w*tal|\w*schlucht|gorge|wasserfall|waterfall|\w*brücke|bridge|ski\w*|piste|mountains?|berge?)\b/i;
  const RXNIX = /\b(flora|flowers?|blumen?|blüten?|fleurs?|orchid\w*|orchideen?|inflorescen\w+|plants?|pflanzen?|fungi|pilze?|mushrooms?|lichens?|insects?|insekten?|butterfl\w+|schmetterlinge?|lepidoptera|beetles?|käfer|spiders?|spinnen?|birds?|vögel|aves|animals?|tiere|fauna|cows?|cattle|kühe|sheep|goats?|dogs?|ants|ameisen|portraits?|people|politicians?|persons?|plaques?|gedenktafel\w*|signs?|schild(er)?|wegweiser|signpost\w*|information boards?|cars|automobiles?|buses|trucks?|locomotives?|lokomotiven?|rolling stock|food|cuisine|altars?|organs?|stained glass|doors?|fenster|windows|graffiti|construction sites?|baustellen?|parking|parkplatz|parkplätze|fountains?|brunnen|graves?|cemetery|cemeteries|friedhof|war memorials?|substations?|pylons?|transformer|toilets?|rubbish|close-ups?|macro|nahaufnahme|arthropods?|hoverfl\w+|dragonfl\w+|damselfl\w+|male|female|underside|upperside|imago|trains|rail(way)? vehicles|WAB B\w+|ABe \d)\b/i;
  const NAMEN = /^(rundweg|wanderung|skitour|schneeschuhtour|bergtour|panoramaweg|hoehenweg|winterwanderweg|rundtour|station|bahnhof|schweiz|hutte|huette)$/;
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = (L) => [...new Set((Array.isArray(L) ? L : [L]).flatMap((t) => norm(t).split(/[^a-z]+/)).filter((w) => w.length >= 5 && !NAMEN.test(w)))];
  S.words = words;
  // Faktor unter 1 = nützlicher. o: { words, winter }
  S.use = (x, o = {}) => {
    const t = (x.wp || '') + ' ' + (x.name || ''); let f = RXNIX.test(t) ? 4.5 : x.nix ? 2.4 : 1; if (f < 4 && RXGUT.test(t)) f *= 0.66;
    if (o.words?.length) { const n = norm(t); if (o.words.some((w) => n.includes(w))) f *= 0.5; }
    const d = /^(?:\d+\.(\d+)\.)?((?:18|19|20)\d{2})$/.exec(String(x.date || '')); if (d) { if (+d[2] < 2008) f *= 1.35; if (d[1] && o.winter !== undefined) { const m = +d[1], w = m === 12 || m <= 3; if (m !== 4 && m !== 11) f *= w === !!o.winter ? 0.86 : 1.2; } }
    return f;
  };
  const score = (x, o) => {
    const ar = x.w && x.h ? x.w / x.h : 1.5;
    const shape = ar >= 1.2 && ar <= 2.4 ? 0.78 : ar < 0.9 ? 1.55 : 1;
    const old = RXOLD.test((x.name || '') + ' ' + (x.who || '')) ? 3.5 : 1;
    const res = x.w >= 2400 ? 0.76 : x.w >= 1400 ? 0.9 : x.w && x.w < 1000 ? 1.8 : 1;
    return (x.sc = (x.d + 140) * ({ 360: 0.45, drone: 0.55, wide: 0.72, street: 0.8 }[x.kind] || 1) * (x.wp ? 0.2 : x.wd ? 0.35 : 1) * (x.qi ? 0.35 : 1) * shape * res * old * S.use(x, o || { winter: AP.settings?.season === 'winter' }));
  };
  // HTML von Commons (Urheber) sicher zu Text machen: DOMParser führt nichts aus und lädt nichts
  const txt = (h) => { try { return (new DOMParser().parseFromString(String(h || ''), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90); } catch { return ''; } };
  // Urheber aus dem Commons-Feld «Artist»: Vorlagen, Tabellen und Upload-Hinweise entfernen, nur den Namen behalten
  const JUNK_TXT = [/this file was uploaded with[^.]*\.?/gi, /note:\s*this image is a panorama[^.]*\.?/gi, /\b(File|Datei):\S+/gi, /\(?\b(talk|diskussion|contribs?|beiträge)\b\)?/gi, /\bUser:/gi, /\bown work\b/gi, /\beigenes werk\b/gi, /\bunknown author\b|\bunbekannt\b/gi, /\bphoto(graph)?\s+(by|von)\s+/gi, /\bfoto:\s*/gi, /\bby\s+/i];
  S.artist = (h) => {
    let s = String(h || '');
    if (!s) return '';
    try {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      doc.querySelectorAll('table, div, style, script, sup, .plainlinks, .noprint, .mw-collapsible, .licensetpl, .metadata, .fileinfotpl, .error').forEach((n) => n.remove());
      s = doc.body.textContent || '';
    } catch { s = s.replace(/<[^>]+>/g, ' '); }
    s = s.replace(/\s+/g, ' ').trim();
    const assumed = /no machine-readable author provided\.?\s*(.+?)\s+(assumed|vermutet)/i.exec(s);
    if (assumed) s = assumed[1];
    else s = s.replace(/no machine-readable author provided\.?/gi, '');
    for (const rx of JUNK_TXT) s = s.replace(rx, ' ');
    s = s.replace(/https?:\/\/\S+/g, ' ').replace(/[|•·]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:\-–]+$/g, '').trim();
    if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, '') + ' …';
    return /[a-zà-ÿ]/i.test(s) ? s : '';
  };
  // Aufnahmedatum robust lesen: ISO (2014-07-23 / 2014:07:23), Schweizer Format (23.7.2014), sonst nur das Jahr
  const MON = { jan: 1, januar: 1, january: 1, janvier: 1, gennaio: 1, feb: 2, februar: 2, february: 2, fevrier: 2, 'février': 2, febbraio: 2, mar: 3, 'märz': 3, maerz: 3, march: 3, mars: 3, marzo: 3, apr: 4, april: 4, avril: 4, aprile: 4, may: 5, mai: 5, maggio: 5, jun: 6, juni: 6, june: 6, juin: 6, giugno: 6, jul: 7, juli: 7, july: 7, juillet: 7, luglio: 7, aug: 8, august: 8, 'août': 8, aout: 8, agosto: 8, sep: 9, sept: 9, september: 9, septembre: 9, settembre: 9, oct: 10, okt: 10, oktober: 10, october: 10, octobre: 10, ottobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, dez: 12, dezember: 12, december: 12, 'décembre': 12, decembre: 12, dicembre: 12 };
  S.photoDate = (h) => {
    const dt = /datetime="(\d{4}-\d{2}-\d{2})/.exec(String(h || ''));
    const s = dt ? dt[1] : txt(h);
    let m = /(\d{4})[-:.\/](\d{1,2})[-:.\/](\d{1,2})/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return `${+m[3]}.${+m[2]}.${m[1]}`;
    m = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return `${+m[1]}.${+m[2]}.${m[3]}`;
    // «3 August 2018», «3. August 2018», «August 3, 2018»
    m = /\b(\d{1,2})\.?\s+([a-zà-ÿ]{3,9})\.?\s+(\d{4})\b/i.exec(s);
    if (m && MON[m[2].toLowerCase()] && +m[1] <= 31) return `${+m[1]}.${MON[m[2].toLowerCase()]}.${m[3]}`;
    m = /\b([a-zà-ÿ]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(s);
    if (m && MON[m[1].toLowerCase()] && +m[2] <= 31) return `${+m[2]}.${MON[m[1].toLowerCase()]}.${m[3]}`;
    m = /\b(1[89]\d{2}|20\d{2})\b/.exec(s);
    return m ? m[1] : '';
  };

  // ---------- Was für ein Bild ist es? ----------
  const RX360 = /(^|[\s_(:-])360(°|[\s_.-]|$)|\bspherical|\bsph[äe]risch|equirect|photo ?sphere|pano360|kugelpanorama|vollpanorama/i;
  const RXDRONE = /(^|[^a-z])(drones?|drohnen?|dji|mavic|uav|quadcopter|multicopter)(?![a-z])|\bphantom ?\d|\baerial (photo|view|image|shot|panoram|picture|footage)|\bluftaufnahme|\bluftbild|\bvogelperspektive|\bfrom the air\b/i;
  const RXOLD = /swisstopo|\.tiff?$|ETH-BIB|LBS[ _]|Com_L|luftbildarchiv|infrarot|infrared|historisch|\b19[0-8]\d\b/i; // alte Luftbild-Scans/Infrarot ausfiltern
  // Dateinamen lesbar machen: Wikidata-IDs, Mapillary-Timestamps und Kamera-Nummern weg
  const cleanName = (n) => {
    const x = String(n || '')
      .replace(/^Mapillary\b.*$/i, '')
      .replace(/\(?\bQ\d{2,}\b\)?/g, '')
      .replace(/\b(IMG|DSC|DSCN|DJI|PXL|GOPR|MVIMG|P)[ _-]?\d{3,}[\w-]*/gi, '')
      .replace(/\b[0-9a-f]{12,}\b/gi, '')
      .replace(/\b\d{4}-\d{2}-\d{2}[\sT_-]\d{2}H\d{2}M\d{2}S\d*\b/gi, '')
      .replace(/\b\d{8}[ _-]?\d{4,6}\b/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,.;:_-]+|[\s,.;:_-]+$/g, '')
      .trim();
    return x.length >= 3 ? x : '';
  };
  S.cleanName = cleanName;
  const RXNOIMG = /\.(svg|pdf|ogg|oga|ogv|webm|mp3|wav|flac|midi?|djvu|stl|gif|tab|map|json)$/i;
  // keine Satellitenfotos aus dem All, Karten, Wappen, Logos, Pläne, alte Scans usw.
  const RXJUNK = /\b(ISS\d{2,3}|STS-?\d{2,3}|view of earth|landsat|sentinel-?\d|astronaut|satellite image|karte|landkarte|map of|location map|location_map|location map\.svg|locator map|lagekarte|positionskarte|situationsplan|topographic map|relief map|carte|wappen|coat of arms|blason|logo|unsplash|icon|symbolbild|stock photo|diagram|diagramm|grundriss|floor plan|fahrplan|briefmarke|stamp|signatur|signature|plakat|poster|screenshot|scan of|postkarte|postcard|zeitung|newspaper|black and white|schwarzweiss|historical aerial|nasa|satellitenbild|orthofoto|orthophoto|interior|innenansicht|innenraum|intérieur|interno|document|dokument|urkunde|manuscript|handschrift|brochure|flyer|speisekarte|chart)\b/i;
  const RXQI = /quality images|featured pictures|valued images|pictures of the day|exzellente bilder|wiki loves earth \d{4} winners/i;
  function kindOf(title, cats, w, h) {
    const t = title + ' ' + (cats || '');
    const ar = w && h ? w / h : 0;
    if (ar && Math.abs(ar - 2) < 0.03 && (RX360.test(t) || w >= 4000)) return '360';
    if (!ar && RX360.test(title)) return '360';
    if (RXDRONE.test(t) && !RXOLD.test(title)) return 'drone';
    if (ar > 2.3) return 'wide';
    return 'foto';
  }

  // ---------- Wikimedia Commons ----------
  const cq = (p) => CMS + '?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...p }).toString();
  const II = { prop: 'imageinfo|coordinates', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName|DateTimeOriginal|Categories|Assessments|GPSImgDirection|GPSDestLatitude|GPSDestLongitude', colimit: 'max' };
  const bearingOf = (a, b) => {
    const r = Math.PI / 180, la1 = a[1] * r, la2 = b[1] * r, dl = (b[0] - a[0]) * r;
    const y = Math.sin(dl) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  };
  const parseDir = (em, ll) => {
    const d = parseFloat(String(em.GPSImgDirection?.value || '').replace(',', '.'));
    if (Number.isFinite(d) && d >= 0 && d <= 360) return d;
    const dla = parseFloat(em.GPSDestLatitude?.value), dlo = parseFloat(em.GPSDestLongitude?.value);
    if (Number.isFinite(dla) && Number.isFinite(dlo) && ll && (Math.abs(dla - ll[1]) > 1e-5 || Math.abs(dlo - ll[0]) > 1e-5)) return bearingOf(ll, [dlo, dla]);
    return undefined;
  };
  const pages = (d) => { const p = d?.query?.pages; return Array.isArray(p) ? p : p ? Object.values(p) : []; };
  const cms = new Map(); // pageid -> Bild
  // Wikimedia liefert Vorschaubilder neu über thumb.wikimedia.org mit utm-Anhang: auf den bewährten upload-Server umschreiben (gleiche Datei, wird nicht von Werbeblockern gefiltert)
  const cleanThumb = (u) => String(u || '').replace('://thumb.wikimedia.org/', '://upload.wikimedia.org/').replace(/\?utm_[^#]*$/, '');
  function cItem(p, ll0, wp) {
    if (!Array.isArray(ll0)) ll0 = null; // auch über .map() aufgerufen (dann Index und Liste)
    if (typeof wp !== 'string') wp = null;
    const ii = p?.imageinfo?.[0], c = p?.coordinates?.[0] || (ll0 && { lon: ll0[0], lat: ll0[1] });
    const tN = String(p.title || '').replace(/_/g, ' ');
    if (!ii || !c || !ii.thumburl || RXNOIMG.test(tN) || RXJUNK.test(tN) || (RXOLD.test(tN) && !wp) || (ii.mime && !/^image\/(jpeg|png|webp)/.test(ii.mime))) return null;
    if (ii.width && ii.height && (ii.width < 800 || ii.height < 480)) return null;
    const em = ii.extmetadata || {};
    if ((RXJUNK.test(em.Categories?.value || '') || RXOLD.test(em.Categories?.value || '')) && !wp) return null;
    // Unsplash-Importe sind meist Symbolbilder ohne Ortsbezug
    if (/unsplash/i.test((em.Categories?.value || '') + ' ' + (em.Artist?.value || ''))) return null;
    const it = {
      src: 'cm', id: p.pageid, ll: [c.lon, c.lat], kind: kindOf(p.title, em.Categories?.value, ii.width, ii.height),
      // ausgezeichnete Bilder: Kategorie («Quality images», «Featured pictures») oder Commons-Bewertung
      qi: RXQI.test(em.Categories?.value || '') || /\S/.test(txt(em.Assessments?.value)), wp: wp || cms.get(p.pageid)?.wp || null,
      nix: RXNIX.test((em.Categories?.value || '').replace(/\|/g, ' , ')) ? 1 : 0,
      name: cleanName(p.title.replace(/^(File|Datei):/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ')),
      w: ii.width, h: ii.height, url: ii.url, th: cleanThumb(ii.thumburl), page: ii.descriptionurl, dir: parseDir(em, [c.lon, c.lat]),
      who: S.artist(em.Artist?.value), lic: txt(em.LicenseShortName?.value), date: S.photoDate(em.DateTimeOriginal?.value)
    };
    // 3.61: zuerst die kleine Vorschau (330 px, schnell), die schärfere Version lädt die Leiste erst bei Bedarf nach
    it.thumb = size(it, 330);
    cms.set(it.id, it);
    return it;
  }
  // Wikimedia liefert Vorschaubilder in festen Breiten (250, 500, 960, 1280, 1920, 3840)
  function size(it, want) {
    if (!it.w || it.w <= want) return /\.(jpe?g|png|webp)$/i.test((it.url || '').split('?')[0]) ? it.url : it.th;
    return it.th.replace(/(\d+)px-(?!.*\d+px-)/, want + 'px-');
  }
  // Standardbreiten von Wikimedia: passend zur Anzeigegrösse (CSS-Pixel) mal Pixeldichte wählen
  const WS = [330, 500, 960, 1280, 1920];
  const dpr = () => Math.min(3, window.devicePixelRatio || 1);
  const fit = (it, cssW) => size(it, WS.find((w) => w >= cssW * dpr()) || 1920);
  // srcset in Standardbreiten (nur kleiner als das Original), der Browser wählt nach Bildschirm
  const srcset = (it, max = 1280) => (it?.src === 'cm' && it.th && it.w ? WS.filter((w) => w <= max && w < it.w).map((w) => `${size(it, w)} ${w}w`).join(', ') : '');
  const imgSet = (it, cssW, max) => { const s = srcset(it, max); return s ? ` srcset="${AP.esc(s)}" sizes="${cssW}px"` : ''; };
  S.fit = fit;
  // o: { prio, timeout } – prio für die gerade geöffnete Ortsansicht
  async function cNear(ll, r = 2500, n = 40, o = {}) {
    const d = await AP.fetchJSON(cq({ generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(Math.min(10000, Math.round(r))), ggslimit: String(n), ggsnamespace: '6', ...II }), { ttl: 36e5, timeout: o.timeout || 12000, prio: !!o.prio }).catch(() => null);
    return pages(d).map(cItem).filter(Boolean);
  }
  // Commons-Fotos mit wachsendem Umkreis (1, 3, 8 km), bis genug gute Bilder da sind
  async function cGrow(ll, want = 20, radii = [1000, 3000, 8000]) {
    const m = new Map();
    for (const r of radii) {
      (await cNear(ll, r, 50)).forEach((x) => m.set(x.id, x));
      if (m.size >= want) break;
    }
    return [...m.values()];
  }
  // Von Commons geprüfte und ausgezeichnete Bilder in der Umgebung: eine Anfrage, dafür die besten
  const qcells = new Map();
  function qNear(ll, km = 6, o = {}) {
    const k = ll[1].toFixed(2) + ',' + ll[0].toFixed(2) + ':' + km; if (qcells.has(k)) return qcells.get(k);
    const p = AP.fetchJSON(cq({ generator: 'search', gsrnamespace: '6', gsrlimit: '40', gsrsearch: `nearcoord:${km}km,${ll[1].toFixed(4)},${ll[0].toFixed(4)} incategory:"Quality images|Featured pictures on Wikimedia Commons|Valued images"`, ...II }), { ttl: 864e5, timeout: o.timeout || 12000, prio: !!o.prio })
      .then((d) => { if (!d || d.error) qcells.delete(k); const L = pages(d).map((x) => cItem(x)).filter(Boolean); L.forEach((x) => { x.qi = true; }); addPts(L); return L; }).catch(() => { qcells.delete(k); return []; });
    qcells.set(k, p); return p;
  }
  async function cById(id) {
    if (cms.get(id)?.url) return cms.get(id);
    const d = await AP.fetchJSON(cq({ pageids: String(id), ...II }), { ttl: 864e5, timeout: 12000 });
    return pages(d).map(cItem).filter(Boolean)[0] || null;
  }
  // Titelbilder der Wikipedia-Artikel in der Nähe (Gipfel, Seen, Hütten, Dörfer): meist die besten Bilder eines Orts
  const WPS = ['de', 'fr', 'it', 'en'];
  const wcells = new Map();
  // all = false: nur Landessprache (beim Verschieben der Karte, damit nicht jede Bewegung vier Anfragen auslöst)
  // o: { prio, timeout, onPart } – onPart(bilder) liefert die Bilder der Landessprache sofort, die übrigen Sprachen danach
  function wNear(ll, r = 8000, all = true, o = {}) {
    const k = (Math.round(ll[0] * 40) / 40) + ':' + (Math.round(ll[1] * 40) / 40) + ':' + r + (all ? '' : ':1');
    if (wcells.has(k)) return wcells.get(k);
    const lang = ll[0] < 7.2 && ll[1] < 47 ? 'fr' : ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
    // Artikel mit Titelbild in einer Sprache; null = Anfrage fehlgeschlagen
    const geo = (lg) => AP.fetchJSON(`https://${lg}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(Math.min(10000, r)), ggslimit: '40', prop: 'pageimages|coordinates', piprop: 'name', pilicense: 'free' }), { ttl: 864e5, timeout: o.timeout || 12000, prio: !!o.prio })
      .then((d) => pages(d).filter((a) => a.pageimage && a.coordinates?.[0] && !RXNOIMG.test(a.pageimage) && !RXJUNK.test(a.pageimage.replace(/_/g, ' '))).map((a) => ({ a, lg })))
      .catch(() => null);
    const p = (async () => {
      // Landessprache sofort zeigen, de, fr, it und en gesammelt danach (eine Commons-Anfrage statt drei): jede Wikipedia hat andere Titelbilder
      const langs = all ? [lang, ...WPS.filter((l) => l !== lang)] : [lang];
      const seen = new Set();
      let ok = false;
      const part = async (res) => {
        if (!res) return [];
        ok = true;
        const byFile = new Map();
        res.forEach(({ a, lg }) => {
          const f = 'File:' + a.pageimage.replace(/_/g, ' ');
          if (!seen.has(f)) { seen.add(f); byFile.set(f, { ll: [a.coordinates[0].lon, a.coordinates[0].lat], title: a.title, lg }); }
        });
        if (!byFile.size) return [];
        const out = await fromFiles(byFile, (it, a) => { it.wp = a.title; it.wpLang = a.lg; }, o);
        if (out.length) o.onPart?.(out);
        return out;
      };
      const first = geo(langs[0]).then(part);
      const rest = langs.length > 1 ? Promise.all(langs.slice(1).map(geo)).then((rs) => (rs.every((x) => x === null) ? null : rs.flat().filter(Boolean))).then(part) : Promise.resolve([]);
      const outs = await Promise.all([first, rest]);
      if (!ok) { wcells.delete(k); return []; }
      return outs.flat();
    })();
    wcells.set(k, p);
    return p;
  }
  // Bilddaten (Grösse, Lizenz, Urheber) für bekannte Dateien von Commons holen. byFile: «File:Name» -> { ll: Objekt, title? }
  // 3.61: Pakete à 25 Dateien gleichzeitig statt nacheinander
  async function fromFiles(byFile, done, o = {}) {
    const out = [], names = [...byFile.keys()], chunks = [];
    for (let i = 0; i < names.length; i += 25) chunks.push(names.slice(i, i + 25));
    const res = await Promise.all(chunks.map((c) => AP.fetchJSON(cq({ titles: c.join('|'), ...II }), { ttl: 864e5, timeout: o.timeout || 12000, prio: !!o.prio }).catch(() => null)));
    for (const cd of res) {
      pages(cd).forEach((pg) => {
        const a = byFile.get(pg.title?.replace(/_/g, ' '));
        if (!a) return;
        const camC = pg.coordinates?.[0];
        const camLl = camC ? [camC.lon, camC.lat] : null;
        const camDist = camLl ? AP.dist(camLl, a.ll) : 0;
        // Echte Kameraposition + echte Blickrichtung (Kamera -> Objekt), wenn beide vorhanden sind!
        const useCam = camLl && camDist >= 15 && camDist <= 3000;
        const it = cItem({ ...pg, coordinates: null }, useCam ? camLl : a.ll, a.title || null);
        if (!it) return;
        if (!Number.isFinite(it.dir) && useCam) it.dir = bearingOf(camLl, a.ll);
        done(it, a);
        out.push(it);
      });
    }
    addPts(out);
    return out;
  }
  S.wNear = wNear;

  // Wikidata: Bild (P18) von Gipfeln, Seen, Hütten, Kapellen usw. in der Nähe, auch ohne Wikipedia-Artikel
  const WDQ = 'https://query.wikidata.org/sparql';
  const dcells = new Map();
  function dNear(ll, r = 6000, o = {}) {
    const k = (Math.round(ll[0] * 40) / 40) + ':' + (Math.round(ll[1] * 40) / 40) + ':' + r;
    if (dcells.has(k)) return dcells.get(k);
    const p = (async () => {
      const q = `SELECT ?item ?itemLabel ?img ?coord WHERE { SERVICE wikibase:around { ?item wdt:P625 ?coord. bd:serviceParam wikibase:center "Point(${ll[0].toFixed(4)} ${ll[1].toFixed(4)})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "${(Math.min(10000, r) / 1000).toFixed(1)}". } ?item wdt:P18 ?img. SERVICE wikibase:label { bd:serviceParam wikibase:language "de,fr,it,en". } } LIMIT 60`;
      const d = await AP.fetchJSON(WDQ + '?' + new URLSearchParams({ format: 'json', query: q }).toString(), { ttl: 864e5, timeout: o.timeout || 15000 }).catch(() => null);
      const rows = d?.results?.bindings;
      if (!Array.isArray(rows)) { dcells.delete(k); return []; }
      const byFile = new Map();
      for (const b of rows) {
        let f = '';
        try { f = decodeURIComponent(String(b.img?.value || '').split('/Special:FilePath/')[1] || '').replace(/_/g, ' '); } catch { f = ''; }
        const c = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord?.value || '');
        if (!f || !c || RXNOIMG.test(f) || RXJUNK.test(f) || byFile.has('File:' + f)) continue;
        const label = String(b.itemLabel?.value || '');
        byFile.set('File:' + f, { ll: [+c[1], +c[2]], label: /^Q\d+$/.test(label) ? '' : label, q: String(b.item?.value || '').split('/').pop() });
      }
      return fromFiles(byFile, (it, a) => { if (!it.wp) { it.wd = a.q; if (a.label) it.name = a.label; } }, o);
    })();
    dcells.set(k, p);
    return p;
  }
  S.dNear = dNear;
  S.cleanThumb = cleanThumb;

  // Turbo-Vorschaubild: persistenter 7-Tage-Cache (0 ms beim Wiederöffnen) + parallele 500px-Suche (3-5x schneller, nur echte Ortsbilder!)
  const thCache = new Map();
  const TH_LS = 'ap2_th500_v3';
  let thDisk = {}; try { for (const k of ['ap2_th500_v2', 'ap2_photos_v1']) localStorage.removeItem(k); } catch {} // Bilder aus der alten Auswahl
  try { thDisk = JSON.parse(localStorage.getItem(TH_LS) || '{}') || {}; } catch { thDisk = {}; }
  let thSaveT = 0;
  const saveThDisk = (k, url) => {
    if (!url) return;
    thDisk[k] = [url, Date.now()];
    clearTimeout(thSaveT);
    thSaveT = setTimeout(() => {
      try {
        const ent = Object.entries(thDisk).sort((a, b) => b[1][1] - a[1][1]).slice(0, 420);
        thDisk = Object.fromEntries(ent);
        localStorage.setItem(TH_LS, JSON.stringify(thDisk));
      } catch {}
    }, 600);
  };
  const cleanPart = (s) => String(s || '').replace(/\b(rundweg|rundtour|rundwanderung|wanderung|winterwanderung|schneeschuh(tour)?|skitour|höhenweg|gratweg|weg|pfad|trail|route|etappe|via)\b/gi, '').replace(/[()]/g, '').replace(/\s{2,}/g, ' ').trim();
  const nameParts = (name, opts = {}) => {
    const raw = String(name || '').split(/\s*[–—|:,]\s*/).map(cleanPart).filter((x) => x.length >= 3);
    if (opts.from) { const f = cleanPart(opts.from.split(',')[0]); if (f.length >= 3 && !raw.includes(f)) raw.push(f); }
    return [...new Set(raw)].slice(0, 2);
  };
  const okWpImg = (x, ll, maxM) => {
    const t = x?.thumbnail;
    if (!t?.source || RXNOIMG.test(x.pageimage || '') || RXJUNK.test((x.pageimage || '').replace(/_/g, ' ')) || RXOLD.test(x.pageimage || '')) return false;
    if (t.width && t.height && t.width < t.height * 0.85) return false;
    const c = x.coordinates?.[0];
    if (ll && maxM) {
      if (!c || AP.dist(ll, [c.lon, c.lat]) > maxM) return false;
    } else if (ll && c) {
      if (c.lat < 45.65 || c.lat > 47.9 || c.lon < 5.8 || c.lon > 10.65) return false;
    }
    return true;
  };
  S.thumbFor = (ll, name, opts = {}) => {
    const parts = nameParts(name, opts);
    if (!ll && !parts.length) return Promise.resolve(null);
    const k = ll ? `e5:${(Math.round(ll[0] * 100) / 100).toFixed(2)},${(Math.round(ll[1] * 100) / 100).toFixed(2)}:${(parts[0] || '').toLowerCase()}` : 'n5:' + (parts[0] || '').toLowerCase();
    if (thCache.has(k)) return thCache.get(k);
    const hitDisk = thDisk[k];
    if (hitDisk && Date.now() - hitDisk[1] < 7 * 864e5) {
      const p0 = Promise.resolve(hitDisk[0] ? cleanThumb(hitDisk[0]) : null);
      thCache.set(k, p0);
      return p0;
    }
    const p = (async () => {
      const lang = ll && ll[0] < 7.05 && ll[1] < 46.95 ? 'fr' : ll && ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
      const nameWp = (qn, lg = lang, maxDist = 14000) => {
        if (!qn) return Promise.resolve(null);
        const suffix = lg === 'fr' ? ' Suisse' : lg === 'it' ? ' Svizzera' : ' Schweiz';
        const nu = `https://${lg}.wikipedia.org/w/api.php?` + new URLSearchParams({
          action: 'query', format: 'json', formatversion: '2', origin: '*',
          generator: 'search', gsrsearch: qn + suffix, gsrlimit: '5',
          prop: 'pageimages|coordinates', pithumbsize: '500', pilicense: 'free'
        });
        return AP.fetchJSON(nu, { ttl: 864e5, timeout: 6000 }).then((nd) =>
          pages(nd).sort((a, b) => (a.index || 99) - (b.index || 99)).find((x) => okWpImg(x, maxDist ? ll : null, maxDist))?.thumbnail?.source || null
        ).catch(() => null);
      };
      const geoWp = (rad, lg = lang) => {
        if (!ll) return Promise.resolve(null);
        const gu = `https://${lg}.wikipedia.org/w/api.php?` + new URLSearchParams({
          action: 'query', format: 'json', formatversion: '2', origin: '*',
          generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(Math.min(10000, rad)), ggslimit: '25',
          prop: 'pageimages|coordinates', pithumbsize: '500', pilicense: 'free'
        });
        return AP.fetchJSON(gu, { ttl: 864e5, timeout: 6000 }).then((gd) =>
          pages(gd)
            .filter((x) => okWpImg(x, ll, rad + 1000))
            .sort((a, b) => AP.dist(ll, [a.coordinates[0].lon, a.coordinates[0].lat]) - AP.dist(ll, [b.coordinates[0].lon, b.coordinates[0].lat]))[0]?.thumbnail?.source || null
        ).catch(() => null);
      };
      // 1. Name-Suche & 5-km-Umgebung PARALLEL starten (schnell & präzise)
      const [n1, g5, n1l] = await Promise.all([nameWp(parts[0], 'de'), geoWp(5000, lang), lang !== 'de' ? nameWp(parts[0], lang) : null]);
      const fast = n1 || n1l || g5;
      if (fast) { const f = cleanThumb(fast); saveThDisk(k, f); return f; }
      // 2. Breitere 10-km-Suche (Commons + Wikipedia + Startort/Region) PARALLEL -> garantiert echte Schweizer Fotos!
      const [cm, g10, n2] = await Promise.all([
        ll ? Promise.all([qNear(ll, 6), cNear(ll, 9500, 30)]).then((two) => {
          const o = { words: words(parts), winter: AP.settings?.season === 'winter' }, arr = [...new Map(two.flat().map((x) => [x.id, x])).values()].filter((x) => x.kind !== '360' && (!x.w || !x.h || x.w >= x.h * 0.9) && S.use(x) < 2); arr.forEach((x) => { x.d = AP.dist(ll, x.ll); score(x, o); });
          const best = arr.sort(byScore)[0];
          return best ? size(best, (window.devicePixelRatio || 1) > 1.3 ? 500 : 330) : null;
        }).catch(() => null) : Promise.resolve(null),
        geoWp(10000, lang),
        nameWp(parts[1] || opts.region || '', 'de', ll ? (parts[1] ? 22000 : 55000) : 0)
      ]);
      let res = cm || g10 || n2 || (opts.region ? await nameWp(opts.region, 'de', ll ? 55000 : 0) : null) || null;
      if (res) res = cleanThumb(res);
      if (res) saveThDisk(k, res);
      else setTimeout(() => thCache.delete(k), 60e3); // nichts gefunden oder kurz kein Netz: später nochmals versuchen
      return res;
    })();
    thCache.set(k, p);
    return p;
  };

  // 360°-Panoramen und Drohnenbilder rund um einen Ort (Raster ~12 km, einmal pro Tag)
  const cells = new Map();
  // 3.61: 360° und Drohne in einer einzigen Suche (vorher zwei Anfragen)
  function cSpecial(ll, o = {}) {
    const cx = Math.round(ll[0] * 8) / 8, cy = Math.round(ll[1] * 8) / 8, k = cx + ':' + cy;
    if (cells.has(k)) return cells.get(k);
    const p = AP.fetchJSON(cq({ generator: 'search', gsrnamespace: '6', gsrlimit: '50', gsrsearch: `nearcoord:12km,${cy},${cx} 360° OR spherical OR equirectangular OR photosphere OR Kugelpanorama OR DJI OR drone OR Drohne OR Luftaufnahme OR Mavic OR aerial`, ...II }), { ttl: 864e5, timeout: o.timeout || 15000, prio: !!o.prio })
      .then((d) => { const m = new Map(); pages(d).map(cItem).filter(Boolean).forEach((x) => m.set(x.id, x)); const out = [...m.values()]; addPts(out); return out; })
      .catch(() => { cells.delete(k); return []; });
    cells.set(k, p);
    return p;
  }

  // ---------- Mapillary (nur mit eigenem Schlüssel) ----------
  const MF = 'id,is_pano,thumb_256_url,thumb_1024_url,thumb_2048_url,captured_at,creator,computed_geometry,geometry,compass_angle,computed_compass_angle';
  function mItem(x) {
    const g = x?.computed_geometry || x?.geometry; if (!g?.coordinates) return null;
    return { src: 'mly', id: String(x.id), ll: g.coordinates, kind: x.is_pano ? '360' : 'street', pano: !!x.is_pano, thumb: x.thumb_256_url, sd: x.is_pano ? (x.thumb_2048_url || x.thumb_1024_url) : (x.thumb_1024_url || x.thumb_2048_url), who: x.creator?.username || '', date: x.captured_at, dir: x.computed_compass_angle ?? x.compass_angle };
  }
  async function mNear(ll) {
    const k = S.mKey(); if (!k) return [];
    const r = 0.0025, b = [ll[0] - r, ll[1] - r * 0.7, ll[0] + r, ll[1] + r * 0.7].map((x) => x.toFixed(5)).join(',');
    const d = await AP.fetchJSON(`${MLY}/images?access_token=${encodeURIComponent(k)}&fields=${MF}&bbox=${b}&limit=40`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    return (d?.data || []).map(mItem).filter(Boolean).sort((a, c) => AP.dist(ll, a.ll) - AP.dist(ll, c.ll)).slice(0, 4);
  }
  async function mById(id) {
    const d = await AP.fetchJSON(`${MLY}/${encodeURIComponent(id)}?access_token=${encodeURIComponent(S.mKey())}&fields=${MF}`, { ttl: 6e5, timeout: 12000 });
    return mItem(d);
  }

  // ---------- Panoramax ----------
  const pItem = (f) => ({ src: 'pmx', id: f.id, ll: f.geometry.coordinates, kind: 'street', f, thumb: f.assets?.thumb?.href, date: f.properties?.datetimetz || f.properties?.datetime, dir: Number.isFinite(+(f.properties?.['view:azimuth'])) ? +f.properties['view:azimuth'] : undefined });
  async function nearest(ll) {
    for (const r of [0.0012, 0.004, 0.012, 0.03]) {
      const b = `${ll[0] - r},${ll[1] - r * 0.7},${ll[0] + r},${ll[1] + r * 0.7}`;
      const d = await AP.fetchJSON(`${PMX}/search?bbox=${b}&limit=60`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
      const f = (d?.features || []).map((x) => ({ x, d: AP.dist(ll, x.geometry.coordinates) })).sort((a, c) => a.d - c.d)[0];
      if (f) return f.x;
    }
    return null;
  }
  const pById = async (id) => (await AP.fetchJSON(`${PMX}/search?ids=${encodeURIComponent(id)}`, { ttl: 6e5, timeout: 12000 }))?.features?.[0] || null;

  // ---------- Karte: Linien und Punkte, wo es Bilder gibt ----------
  const pts = new Map(); // Commons-Punkte auf der Karte
  function addPts(arr) {
    let n = 0;
    arr.forEach((x) => { const o = pts.get(x.id); if (!o || (x.url && o.kind !== x.kind)) { pts.set(x.id, { ll: x.ll, kind: x.kind }); n++; } });
    if (!n) return;
    while (pts.size > 5000) pts.delete(pts.keys().next().value);
    const s = AP.map.gl?.getSource?.(C_SRC);
    if (s) s.setData(ptsFc());
  }
  const ptsFc = () => fc([...pts].map(([id, p]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.ll }, properties: { id, k: p.kind } })));
  const SP = ['in', ['get', 'k'], ['literal', ['360', 'drone']]];
  function addLayers() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getStyle?.() || g.getSource(SRC)) return;
    g.addSource(SRC, { type: 'vector', tiles: [PMX + '/map/{z}/{x}/{y}.mvt'], minzoom: 0, maxzoom: 15, attribution: '<a href="https://panoramax.fr" target="_blank" rel="noopener">Panoramax</a>' });
    g.addLayer({ id: L_SEQ, type: 'line', source: SRC, 'source-layer': 'sequences', minzoom: 6.5, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': ['match', ['get', 'type'], 'equirectangular', '#1565C0', COL.street], 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 12, 3, 16, 6], 'line-opacity': 0.85 } });
    g.addLayer({ id: L_PIC, type: 'circle', source: SRC, 'source-layer': 'pictures', minzoom: 15.5, layout: { visibility: 'none' },
      paint: { 'circle-color': COL.street, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 4, 19, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    g.addSource(C_SRC, { type: 'geojson', data: ptsFc(), attribution: '<a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a>' });
    g.addLayer({ id: L_CPT, type: 'circle', source: C_SRC, minzoom: 11.5, filter: ['!', SP], layout: { visibility: 'none' },
      paint: { 'circle-color': ['match', ['get', 'k'], 'wide', COL.wide, COL.foto], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 16, 6], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2, 'circle-opacity': 0.92 } });
    g.addLayer({ id: L_CSP, type: 'circle', source: C_SRC, minzoom: 7.5, filter: SP, layout: { visibility: 'none' },
      paint: { 'circle-color': ['match', ['get', 'k'], '360', COL[360], COL.drone], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 14, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    addMly();
    vis();
  }
  function addMly() {
    const g = AP.map.gl, k = S.mKey();
    if (AP.map.noGL || !g?.getStyle?.()) return;
    if (!k) { [L_MIMG, L_MSEQ].forEach((l) => g.getLayer(l) && g.removeLayer(l)); if (g.getSource(M_SRC)) g.removeSource(M_SRC); return; }
    if (g.getSource(M_SRC)) return;
    g.addSource(M_SRC, { type: 'vector', tiles: [`https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(k)}`], minzoom: 6, maxzoom: 14, attribution: '<a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a>' });
    const before = g.getLayer(L_SEQ) ? L_SEQ : undefined;
    g.addLayer({ id: L_MSEQ, type: 'line', source: M_SRC, 'source-layer': 'sequence', minzoom: 6, layout: { 'line-cap': 'round', visibility: 'none' },
      paint: { 'line-color': COL.mly, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1, 12, 2.5, 16, 5], 'line-opacity': 0.75 } }, before);
    g.addLayer({ id: L_MIMG, type: 'circle', source: M_SRC, 'source-layer': 'image', minzoom: 15.5, layout: { visibility: 'none' },
      paint: { 'circle-color': COL.mly, 'circle-radius': 4, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } }, before);
    vis();
  }
  function vis() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getLayer?.(L_SEQ)) return;
    [L_SEQ, L_PIC, L_CPT, L_CSP, L_MSEQ, L_MIMG].forEach((l) => g.getLayer(l) && g.setLayoutProperty(l, 'visibility', S.on ? 'visible' : 'none'));
  }
  // Fotos im sichtbaren Kartenausschnitt nachladen
  let viewT = 0;
  async function cView() {
    const g = AP.map.gl; if (!S.on || AP.map.noGL || !g) return;
    const z = g.getZoom(), ll = AP.map.visCenter();
    if (z >= 7.5) cSpecial(ll);
    if (z < 11.5) return;
    const b = g.getBounds(), r = Math.max(200, Math.min(10000, AP.dist(ll, [b.getEast(), b.getNorth()])));
    const d = await AP.fetchJSON(cq({ list: 'geosearch', gscoord: `${ll[1].toFixed(3)}|${ll[0].toFixed(3)}`, gsradius: String(Math.round(r)), gslimit: '500', gsnamespace: '6' }), { ttl: 36e5, timeout: 12000 }).catch(() => null);
    addPts((d?.query?.geosearch || []).filter((x) => !RXNOIMG.test(x.title)).map((x) => ({ id: x.pageid, ll: [x.lon, x.lat], kind: kindOf(x.title, '', 0, 0) })));
  }

  // ---------- Modus ein/aus ----------
  S.toggle = (on = !S.on) => {
    S.on = on;
    AP.$('#btnStreet')?.classList.toggle('on', on);
    AP.$('#btnStreet')?.setAttribute('aria-pressed', String(!!on));
    setTimeout(() => AP.emit('street', on), 0);
    document.body.classList.toggle('street-mode', on);
    vis();
    const bar = AP.$('#streetBar');
    if (on) {
      const dot = (k, t) => `<span><i style="background:${COL[k]}"></i>${t}</span>`;
      bar.innerHTML = `<span class="sv-man">${MAN}</span><div class="grow"><b>Fotos und 360°</b><small>Tippe auf einen Punkt oder irgendwo auf die Karte.</small>
        <div class="sv-leg">${dot('street', 'Strasse')}${dot(360, '360°')}${dot('drone', 'Drohne')}${dot('foto', 'Fotos')}${S.mKey() ? dot('mly', 'Mapillary') : ''}</div></div>
        <button class="map-btn sm" id="svBarSet" aria-label="Google- und Mapillary-Schlüssel einstellen" title="Google und Mapillary">${AP.ic('lock', 17)}</button>
        <button class="map-btn sm" id="svBarX" aria-label="Fotos und 360° schliessen">${AP.ic('close', 18)}</button>`;
      bar.classList.remove('hidden');
      AP.$('#svBarX').onclick = () => S.toggle(false);
      AP.$('#svBarSet').onclick = () => S.settings(() => S.on && S.toggle(true));
      if (AP.panel?.get?.() !== 'peek') AP.panel?.set?.('peek');
      // Nie einfach irgendwo hineinzoomen – immer genau dort bleiben, wo der Nutzer gerade schaut!
      setTimeout(() => { cView(); cThumbs(); }, 250);
    } else { bar.classList.add('hidden'); tmTok++; clearThumbs(); }
  };

  // ---------- Ort antippen: alle Bilder in der Nähe sammeln ----------
  let atTok = 0;
  S.gather = async (ll, first) => {
    // Keine Quelle hält die anderen auf: nach 7 Sekunden zählt, was da ist
    S.slow = false;
    const lim = (pr) => Promise.race([Promise.resolve(pr).catch(() => { S.slow = true; return []; }), new Promise((r) => setTimeout(() => r(null), 7000))]).then((x) => { if (!x) S.slow = true; return x || []; });
    const [p, cn, cs, wn, ml, dn] = await Promise.all([
      nearest(ll).then((f) => (f ? [pItem(f)] : [])),
      cGrow(ll, 20, [1000, 3000]), cSpecial(ll), wNear(ll, 3000), mNear(ll), dNear(ll, 3000)
    ].map(lim));
    const all = [...p, ...ml, ...wn, ...dn, ...cn, ...cs.filter((x) => x.kind === '360' || x.kind === 'drone')];
    all.forEach((x) => { x.d = AP.dist(ll, x.ll); score(x); });
    const list = [], seen = new Set();
    const add = (x) => { if (!x) return; const k = x.src + ':' + x.id; if (!seen.has(k)) { seen.add(k); list.push(x); } };
    if (first) add(first);
    // Fotos mit echter Kompass-Blickrichtung (Panoramax/Mapillary/EXIF/Kamera-Vektor) im Umkreis zuerst zeigen
    const street = all.filter((x) => (x.src !== 'cm' || Number.isFinite(x.dir)) && x.d < 350).sort((a, b) => (a.src !== 'cm' ? 0 : 120) + a.d - ((b.src !== 'cm' ? 0 : 120) + b.d))[0];
    if (street) add(street);
    if (S.gKey()) add({ src: 'g', id: 'g', ll, kind: 'google', d: 0 });
    all.filter((x) => x.d < 12000).sort((a, b) => (Number.isFinite(b.dir) - Number.isFinite(a.dir)) * 18 + byScore(a, b)).slice(0, 48).forEach(add);
    return list;
  };
  S.at = async (ll, pt) => {
    let first = null;
    const g = AP.map.gl;
    if (pt && g && !AP.map.noGL) {
      const L = [L_CSP, L_CPT, L_PIC, L_MIMG].filter((l) => g.getLayer(l));
      const fs = g.queryRenderedFeatures([[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]], { layers: L });
      const f = fs.map((x) => { const q = g.project(x.geometry.coordinates); return { x, d: Math.hypot(q.x - pt.x, q.y - pt.y) }; }).sort((a, b) => a.d - b.d)[0]?.x;
      if (f) {
        const id = f.properties.id, src = f.layer.id === L_PIC ? 'pmx' : f.layer.id === L_MIMG ? 'mly' : 'cm';
        first = Object.assign(src === 'cm' && cms.get(+id) ? cms.get(+id) : { src, id: src === 'cm' ? +id : String(id), kind: f.properties.k || (src === 'cm' ? 'foto' : 'street'), stub: true }, { ll: f.geometry.coordinates, d: 0 });
        ll = f.geometry.coordinates;
      }
    }
    if (navigator.onLine === false) { AP.toast('Ohne Internet gibt es keine Fotos', 3000); return; }
    const my = ++atTok, hintEl = AP.$('#streetBar small'), was = 'Tippe auf einen Punkt oder irgendwo auf die Karte.';
    if (hintEl) hintEl.textContent = 'Suche Fotos …'; else AP.toast('Suche Fotos …', 4000);
    const list = await S.gather(ll, first);
    if (hintEl?.isConnected && my === atTok) hintEl.textContent = was;
    if (my !== atTok || (hintEl && !S.on)) return; // inzwischen woanders getippt oder Modus verlassen
    if (!list.length && S.slow) { AP.toast('Die Foto-Quellen antworten gerade nicht. Bitte gleich nochmals tippen.', 4500); return; }
    if (!list.length) {
      AP.modal(`<h2 style="margin:0 0 6px">Hier gibt es noch keine Fotos</h2><p class="muted" style="margin:0 0 14px">Freie Strassenbilder und Fotos gibt es vor allem in Orten, an Strassen und an bekannten Aussichtspunkten. Die Linien und Punkte zeigen, wo es welche gibt.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn primary" href="${gmaps(ll)}" target="_blank" rel="noopener">${AP.ic('external', 18)} In Google Maps ansehen</a><button class="btn ghost" data-close>OK</button></div>
        <p class="muted" style="font-size:12px;margin:12px 0 0">Mit einem eigenen Google-Schlüssel zeigt die App Street View direkt an. <button class="linkbtn" id="svNoSet">${AP.ic('lock', 13)} Schlüssel eintragen</button></p>`, (c, close) => {
        AP.$('#svNoSet', c).onclick = () => { close(); S.settings(); };
      });
      return;
    }
    S.openList(list, 0);
  };

  // ---------- Betrachter ----------
  let viewer = null, marker = null;
  const MAN = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="4.6" r="2.9" fill="#F9A825" stroke="#8D5A00" stroke-width="1"/><path d="M8.2 9.2c0-1 .8-1.8 1.8-1.8h4c1 0 1.8.8 1.8 1.8v5.2h-1.7V22h-1.9v-6.2h-.4V22H9.9v-7.6H8.2z" fill="#F9A825" stroke="#8D5A00" stroke-width="1" stroke-linejoin="round"/></svg>';
  S.MAN = MAN;

  function ensureViewer() {
    if (viewer) return viewer;
    const el = document.createElement('div');
    el.className = 'sv hidden'; el.id = 'sv';
    el.innerHTML = `<canvas class="sv-gl"></canvas><img class="sv-img hidden" alt="Foto"><div class="sv-pan hidden"><img alt="Panorama"></div><div class="sv-msg hidden" id="svMsg"></div>
      <div class="sv-top"><button class="sv-btn" id="svClose" aria-label="Zurück zur Karte">${AP.ic('back', 20)}</button><div class="sv-info grow" id="svInfo"></div><div class="sv-comp" id="svComp" title="Blickrichtung"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.45"/><polygon class="sv-needle" points="12,3.5 15,12.5 12,10.5 9,12.5" fill="#38BDF8"/><polygon class="sv-needle" points="12,20.5 9,12.5 12,14.5 15,12.5" fill="#fff" opacity="0.55"/></svg><span id="svCompTxt">Karte</span></div><button class="sv-btn" id="svSplit" aria-label="Karte nebenan umschalten" title="Vollbild / Karte nebenan">${AP.ic('map', 18)}</button><a class="sv-btn" id="svG" target="_blank" rel="noopener" title="Google Street View">G</a></div>
      <div class="sv-load" id="svLoad"><span class="dots"><i></i><i></i><i></i></span></div>
      <div class="sv-nav"><button class="sv-btn big" id="svPrev" aria-label="Zurück">${AP.ic('back', 22)}</button><span class="sv-hint" id="svHint"></span><button class="sv-btn big" id="svNext" aria-label="Weiter">${AP.ic('next', 22)}</button></div>
      <div class="sv-strip" id="svStrip"></div>`;
    document.body.appendChild(el);
    // Live-Standort & Blickrichtungs-Leiste direkt auf der Karte neben/unter dem Foto
    const hud = document.createElement('div');
    hud.className = 'sv-maphud hidden'; hud.id = 'svMapHud';
    hud.innerHTML = `<span class="sv-mh-dot"></span><span id="svMhTxt">Standort</span><button type="button" id="svPlace" title="Infos und Touren an diesem Aufnahmeort">${AP.ic('route', 14)} Ort & Routen</button><button type="button" id="svRotMap" title="Karte in Blickrichtung drehen">Drehen</button><button type="button" id="svCenter" title="Auf Standort zentrieren">${AP.ic('locate', 15)}</button>`;
    document.body.appendChild(hud);
    viewer = { el, hud, rotMap: false, canvas: AP.$('.sv-gl', el), img: AP.$('.sv-img', el), pan: AP.$('.sv-pan', el), yaw: 0, pitch: 0, fov: 1.35, pano: false };
    viewer.panImg = AP.$('img', viewer.pan);
    AP.$('#svClose', el).onclick = () => S.close();
    AP.$('#svPlace', hud).onclick = () => { const cur = S.cur; if (!cur?.ll) return; S.close(); AP.app.go('place', { ll: cur.ll, name: cur.wp || cur.name || '' }); };
    AP.$('#svCenter', hud).onclick = () => { if (S.cur) placeMarker(S.cur, Math.max(16, AP.map.gl?.getZoom?.() || 16)); };
    AP.$('#svRotMap', hud).onclick = (e) => {
      viewer.rotMap = !viewer.rotMap;
      e.currentTarget.classList.toggle('on', viewer.rotMap);
      if (!viewer.rotMap && !AP.map.noGL && AP.map.gl) AP.map.gl.easeTo({ bearing: 0, duration: 300 });
      else dirMarker();
    };
    AP.$('#svSplit', el).onclick = () => {
      const full = el.classList.toggle('full');
      document.body.classList.toggle('sv-full', full);
      hud.classList.toggle('hidden', full);
      if (S.cur) placeMarker(S.cur, AP.map.gl?.getZoom?.() || 15);
      if (viewer.pano) setTimeout(() => viewer.draw(), 60);
    };
    AP.$('#svPrev', el).onclick = () => step('prev');
    AP.$('#svNext', el).onclick = () => step('next');
    AP.$('#svG', el).addEventListener('click', (e) => {
      if (!S.gKey() || !S.cur) return; // ohne Schlüssel: Link zu Google Maps
      e.preventDefault();
      const ll = S.cur.ll; let g = S.list.find((x) => x.src === 'g');
      if (!g || AP.dist(g.ll, ll) > 30) { g = { src: 'g', id: 'g' + Date.now(), ll, kind: 'google', d: 0 }; S.list.unshift(g); renderStrip(); }
      show(g);
    });
    AP.$('#svStrip', el).addEventListener('click', (e) => { const b = e.target.closest('.sv-th'); if (b) { S._keepView = false; show(S.list[+b.dataset.i]); } });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.key === 'Escape') S.close();
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      if (e.key === 'ArrowRight') step('next');
      if (e.key === 'ArrowLeft') step('prev');
    });
    // Foto nach links oder rechts wischen: nächstes oder vorheriges Bild
    let sw = null;
    viewer.img.addEventListener('pointerdown', (e) => { sw = sw ? null : { x: e.clientX, y: e.clientY }; });
    viewer.img.addEventListener('pointerup', (e) => { if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 'next' : 'prev'); });
    viewer.img.addEventListener('pointercancel', () => { sw = null; });
    viewer.img.draggable = false;
    // Breite Panoramen mit der Maus ziehen & beim Wischen Blickrichtung live auf der Karte mitdrehen!
    let pd = null;
    viewer.pan.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { pd = { x: e.clientX, s: viewer.pan.scrollLeft }; viewer.pan.setPointerCapture(e.pointerId); } });
    viewer.pan.addEventListener('pointermove', (e) => { if (pd) viewer.pan.scrollLeft = pd.s - (e.clientX - pd.x); });
    viewer.pan.addEventListener('pointerup', () => (pd = null));
    viewer.pan.addEventListener('scroll', () => {
      if (!viewer.pan.classList.contains('hidden')) {
        const max = Math.max(1, viewer.pan.scrollWidth - viewer.pan.clientWidth);
        viewer.panFrac = (viewer.pan.scrollLeft / max) - 0.5;
        dirMarker();
      }
    }, { passive: true });
    if (!AP.map.noGL && AP.map.gl) AP.map.gl.on('rotate', () => { if (S.cur) dirMarker(); });
    initGL(viewer);
    return viewer;
  }

  // Kleiner 360°-Betrachter (WebGL, ein Dreieck über den ganzen Schirm)
  function initGL(v) {
    const gl = v.canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision highp float;varying vec2 v;uniform sampler2D t;uniform float yaw,pitch,fov,asp;
      void main(){float f=tan(fov*.5);vec3 d=normalize(vec3(v.x*f*asp,v.y*f,-1.));
      float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp-d.z*sp,d.y*sp+d.z*cp);
      float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy-d.z*sy,d.y,d.x*sy+d.z*cy);
      float lon=atan(d.x,-d.z);float lat=asin(clamp(d.y,-1.,1.));
      gl_FragColor=texture2D(t,vec2(fract(lon/6.2831853+.5),.5-lat/3.1415927));}`));
    gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, x]) => gl.texParameteri(gl.TEXTURE_2D, k, x));
    v.gl = gl; v.u = ['yaw', 'pitch', 'fov', 'asp'].reduce((o, k) => ((o[k] = gl.getUniformLocation(pr, k)), o), {});
    v.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let raf = 0;
    v.draw = () => { if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0;
      const c = v.canvas, dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform1f(v.u.yaw, v.yaw); gl.uniform1f(v.u.pitch, v.pitch); gl.uniform1f(v.u.fov, v.fov); gl.uniform1f(v.u.asp, w / Math.max(1, h));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirMarker();
    }); };
    // Ziehen = umschauen, zwei Finger / Mausrad = zoomen
    const pts = new Map(); let pinch0 = 0, fov0 = 0;
    v.canvas.addEventListener('pointerdown', (e) => { v.canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = v.fov; } });
    v.canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) { v.fov = Math.min(1.9, Math.max(0.45, fov0 * pinch0 / d)); v.draw(); } return; }
      const k = v.fov / v.canvas.clientHeight;
      v.yaw -= (e.clientX - p[0]) * k; v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch + (e.clientY - p[1]) * k));
      pts.set(e.pointerId, [e.clientX, e.clientY]); v.draw();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
    v.canvas.addEventListener('pointerup', up); v.canvas.addEventListener('pointercancel', up);
    v.canvas.addEventListener('wheel', (e) => { e.preventDefault(); v.fov = Math.min(1.9, Math.max(0.45, v.fov * (1 + Math.sign(e.deltaY) * 0.08))); v.draw(); }, { passive: false });
    window.addEventListener('resize', () => v.pano && v.draw());
  }

  function loadImg(url, cors) {
    return new Promise((res, rej) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.onload = () => res(i); i.onerror = rej; i.src = url; });
  }
  const $v = (s) => AP.$(s, viewer.el);
  const load = (on) => $v('#svLoad').classList.toggle('hidden', !on);
  const hint = (t) => ($v('#svHint').textContent = t || '');
  // Anzeige-Art: pano (360° WebGL), img (normales Foto), pan (breites Panorama), frame (Google), msg (Hinweis)
  function mode(m) {
    const v = viewer;
    v.pano = m === 'pano';
    v.canvas.classList.toggle('hidden', m !== 'pano');
    v.img.classList.toggle('hidden', m !== 'img');
    v.pan.classList.toggle('hidden', m !== 'pan');
    $v('#svMsg').classList.toggle('hidden', m !== 'msg');
    v.el.classList.toggle('m-frame', m === 'frame');
    if (m !== 'frame' && v.frame) { v.frame.remove(); v.frame = null; }
  }
  function msg(html) { $v('#svMsg').innerHTML = html; mode('msg'); load(false); }

  const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  function svPadding() {
    if (!viewer || viewer.el.classList.contains('full')) return AP.map.padding?.() || { top: 20, right: 20, bottom: 20, left: 20 };
    if (AP.wide()) return { left: Math.round(window.innerWidth * 0.60), right: 16, top: 24, bottom: 24 };
    return { top: Math.round((window.innerHeight - 64) * 0.56), bottom: 14, left: 14, right: 14 };
  }
  function dirMarker() {
    const it = S.cur, el = marker?.getElement(); if (!it) return;
    const rawBase = it.src === 'pmx' ? it.f?.properties?.['view:azimuth'] : it.dir;
    const isPan = viewer && !viewer.pan.classList.contains('hidden');
    const hasDir = Number.isFinite(rawBase) || viewer?.pano || isPan;
    const base = Number.isFinite(rawBase) ? rawBase : 0;
    const delta = viewer?.pano ? (viewer.yaw * 180) / Math.PI : isPan ? (viewer.panFrac || 0) * 180 : 0;
    const deg = ((Math.round(base + delta) % 360) + 360) % 360;
    const card = DIRS[Math.round(deg / 45) % 8];
    if (el) {
      el.classList.toggle('nodir', !hasDir);
      if (hasDir) {
        const mb = !AP.map.noGL && AP.map.gl ? AP.map.gl.getBearing() : 0;
        el.style.setProperty('--dir', (deg - mb) + 'deg');
      }
    }
    if (hasDir && viewer?.rotMap && !AP.map.noGL && AP.map.gl) AP.map.gl.jumpTo({ bearing: deg });
    const comp = viewer && $v('#svComp'), cTxt = viewer && $v('#svCompTxt');
    if (comp && cTxt) {
      comp.classList.toggle('nodir', !hasDir);
      if (hasDir) {
        comp.style.setProperty('--dir', deg + 'deg');
        cTxt.textContent = `Blick ${card} · ${deg}°`;
      } else {
        cTxt.textContent = 'Aufnahmeort';
      }
    }
    const mh = viewer?.hud && AP.$('#svMhTxt', viewer.hud);
    if (mh) {
      const mll = Array.isArray(AP.map.me?.ll) ? AP.map.me.ll : null;
      const distTxt = mll && it.ll ? ` · ${fmtD(AP.dist(mll, it.ll))} von dir` : '';
      mh.textContent = hasDir ? `Blick ${card} (${deg}°)${distTxt}` : `Aufnahmepunkt${distTxt}`;
    }
  }
  function placeMarker(it, zoom) {
    if (!marker) { const m = document.createElement('div'); m.className = 'sv-mk'; m.innerHTML = '<i></i><b></b>'; marker = AP.map.addHtmlMarker?.(m, it.ll); } else marker.setLngLat(it.ll);
    dirMarker();
    const g = AP.map.gl;
    if (!AP.map.noGL && g) {
      const curZ = g.getZoom();
      // Zoom des Nutzers respektieren: nicht aggressiv auf 16 reinzoomen, nur sanft zentrieren
      const targetZ = curZ < 11.2 ? Math.min(zoom || 13.5, 13.2) : curZ;
      const ms = AP.map.glideMs ? AP.map.glideMs(it.ll, targetZ) : 900;
      // weit weg: hinfliegen wie Google Earth, nah: langsam hinübergleiten
      if (ms > 1100) g.flyTo({ center: it.ll, zoom: targetZ, padding: svPadding(), duration: ms, curve: 1.35, essential: true });
      else g.easeTo({ center: it.ll, zoom: targetZ, padding: svPadding(), duration: Math.max(700, ms), easing: (t) => 1 - Math.pow(1 - t, 3) });
    }
  }

  // Bild laden und passend zeigen (mit sauberer Fallback-Kette, damit 404/429 bei Einzelgrössen nie eine Fehlermeldung auslösen)
  async function pic(it, url, hd, want = 'auto', fallbacks = []) {
    const v = viewer;
    const cands = [...new Set([url, ...fallbacks, it.th, it.thumb, it.url].filter(Boolean))];
    let img = null, cors = true, usedUrl = url;
    for (const u of cands) {
      cors = true;
      try { img = await loadImg(u, true); usedUrl = u; break; }
      catch {
        cors = false;
        try { img = await loadImg(u, false); usedUrl = u; break; }
        catch { img = null; }
      }
      if (S.cur !== it) return;
    }
    if (S.cur !== it) return;
    if (!img) { msg(`<b>Dieses Bild ist gerade nicht erreichbar.</b>${AP.extA(it.page, `${AP.ic('external', 15)} Quelle öffnen`, 'btn sm ghost')}`); return; }
    const ar = img.naturalWidth / img.naturalHeight;
    const m = want === 'auto' && Math.abs(ar - 2) < 0.08 && v.gl && cors ? 'pano' : ar > 2.3 ? 'pan' : 'img';
    if (m === 'pano') {
      const gl = v.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      if (!S._keepView) { v.yaw = 0; v.pitch = 0; v.fov = 1.35; }
      mode('pano'); v.draw();
      hint('Ziehen zum Umschauen');
      // Schärfer nachladen, wenn das Handy es kann
      if (hd && hd !== usedUrl && !AP.map.lowEnd) loadImg(hd, true).then((big) => { if (S.cur === it && v.pano && big.naturalWidth <= v.maxTex) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, big); v.draw(); } }).catch(() => {});
    } else if (m === 'pan') {
      v.panImg.style.height = '';
      v.panImg.onload = () => { const pi = v.panImg; pi.style.height = Math.round(Math.min(v.pan.clientHeight, pi.naturalHeight * 1.6)) + 'px'; v.pan.scrollLeft = (v.pan.scrollWidth - v.pan.clientWidth) / 2; };
      v.panImg.src = (hd && !AP.map.lowEnd) ? hd : usedUrl;
      mode('pan');
      hint('Wischen zum Umschauen');
    } else {
      v.img.src = usedUrl; mode('img');
      const n = S.list.length, i = S.list.indexOf(it); if (n > 1 && i >= 0) hint(`${i + 1} von ${n}`);
    }
    load(false);
    dirMarker();
  }

  // Ein Bild aus der Liste zeigen
  async function show(it) {
    const v = ensureViewer();
    S.cur = it;
    v.el.classList.remove('hidden');
    v.hud.classList.toggle('hidden', v.el.classList.contains('full'));
    document.body.classList.add('sv-open');
    load(true); hint('');
    AP.$$('.sv-th', v.el).forEach((b) => b.classList.toggle('on', S.list[+b.dataset.i] === it));
    AP.$('.sv-th.on', v.el)?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const seq = it.src === 'pmx' && (it.f?.links || []).some((l) => l.rel === 'prev' || l.rel === 'next');
    v.el.classList.toggle('no-seq', !seq);
    if (!seq) { const i = S.list.indexOf(it); $v('#svPrev').disabled = i <= 0; $v('#svNext').disabled = i < 0 || i >= S.list.length - 1; }
    const G = $v('#svG'); G.href = gmaps(it.ll, it.dir); G.classList.toggle('hidden', it.src === 'g');
    try {
      if (it.src === 'g') return showGoogle(it);
      if (it.stub) {
        const full = it.src === 'cm' ? await cById(it.id) : it.src === 'mly' ? await mById(it.id) : pItem(await pById(it.id));
        if (!full) throw new Error('weg');
        Object.assign(it, full, { stub: false, d: it.d, ll: full.ll });
        renderStrip();
        if (S.cur !== it) return;
        return show(it);
      }
      if (it.src === 'pmx') return showPmx(it);
      if (it.src === 'cm') return showCommons(it);
      if (it.src === 'mly') return showMly(it);
    } catch {
      if (S.cur === it) { $v('#svInfo').innerHTML = '<b>Foto</b>'; msg('<b>Dieses Bild ist gerade nicht erreichbar.</b><span>Bitte später nochmals versuchen.</span>'); }
    }
  }
  const dateDe = (d) => { if (typeof d === 'string' && /^\d{1,2}\.\d{1,2}\.\d{4}$|^\d{4}$/.test(d)) return d; const t = d ? new Date(typeof d === 'string' && /^\d{4}:\d\d:\d\d/.test(d) ? d.replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3') : d) : null; return t && !isNaN(t) ? t.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };

  function showPmx(it) {
    const f = it.f, p = f.properties || {};
    const who = (f.providers || []).find((x) => (x.roles || []).includes('producer'))?.name || '';
    $v('#svInfo').innerHTML = `<b>${dateDe(p.datetimetz || p.datetime) || 'Strassenbild'}</b><small>${who ? 'Foto: ' + AP.esc(who) + ' · ' : ''}${AP.esc(p.license || 'CC')} · <a href="https://api.panoramax.xyz/#focus=pic&pic=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">Panoramax</a></small>`;
    it.dir = p['view:azimuth'];
    $v('#svG').href = gmaps(it.ll, it.dir);
    const links = f.links || [];
    $v('#svPrev').disabled = !links.some((l) => l.rel === 'prev'); $v('#svNext').disabled = !links.some((l) => l.rel === 'next');
    placeMarker(it, 16);
    const a = f.assets || {};
    const nav = !$v('#svPrev').disabled || !$v('#svNext').disabled;
    return pic(it, a.sd?.href || a.thumb?.href, a.hd?.href, 'auto', [a.thumb?.href, a.hd?.href]).then(() => { if (S.cur === it && !viewer.pano && nav) hint('Pfeile: weitergehen'); S._keepView = false; });
  }
  function showCommons(it) {
    const kl = { 360: '360°-Panorama', drone: 'Drohnenbild', wide: 'Panorama' }[it.kind];
    $v('#svInfo').innerHTML = `<b>${AP.esc(it.wp || it.name)}</b><small>${it.wp ? `<a href="https://${AP.esc(it.wpLang || 'de')}.wikipedia.org/wiki/${encodeURIComponent(it.wp.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wikipedia</a> · ` : it.wd && /^Q\d+$/.test(it.wd) ? `<a href="https://www.wikidata.org/wiki/${it.wd}" target="_blank" rel="noopener">Wikidata</a> · ` : ''}${it.qi ? 'ausgezeichnetes Bild · ' : ''}${kl ? kl + ' · ' : ''}${it.who ? 'Foto: ' + AP.esc(it.who) + ' · ' : ''}${AP.esc(it.lic || 'freie Lizenz')} · <a href="${AP.esc(it.page)}" target="_blank" rel="noopener">Wikimedia Commons</a>${dateDe(it.date) ? ' · ' + dateDe(it.date) : ''}</small>`;
    placeMarker(it, it.kind === 'drone' || it.kind === '360' ? 14 : 15);
    const big = v4k() ? 3840 : 1920;
    if (it.kind === '360') return pic(it, size(it, 1920), size(it, big), 'auto');
    if (it.kind === 'wide') return pic(it, size(it, 1920), size(it, big), 'flat');
    // Sofort gecachtes Vorschaubild zeigen (0 ms), danach hochauflösend nachschärfen
    if (it.thumb && viewer?.img) { viewer.img.src = it.thumb; mode('img'); load(false); }
    return pic(it, size(it, AP.map.mobile ? 1280 : 1920), null, 'flat');
  }
  const v4k = () => !AP.map.lowEnd && (viewer?.maxTex || 0) >= 4096;
  function showMly(it) {
    $v('#svInfo').innerHTML = `<b>${dateDe(it.date) || 'Strassenbild'}</b><small>${it.who ? 'Foto: ' + AP.esc(it.who) + ' · ' : ''}CC BY-SA 4.0 · <a href="https://www.mapillary.com/app/?pKey=${encodeURIComponent(it.id)}" target="_blank" rel="noopener">Mapillary</a></small>`;
    placeMarker(it, 16);
    return pic(it, it.sd, null, it.pano ? 'auto' : 'flat');
  }
  function showGoogle(it) {
    const v = viewer, k = S.gKey();
    $v('#svInfo').innerHTML = `<b>Google Street View</b><small>Bilder von Google, über die offizielle Google-Maps-Schnittstelle</small>`;
    placeMarker(it, 16);
    if (!k) { msg(`<b>Für Street View in der App braucht es einen eigenen Google-Schlüssel.</b><a class="btn sm primary" href="${gmaps(it.ll)}" target="_blank" rel="noopener">${AP.ic('external', 15)} In Google Maps ansehen</a>`); return; }
    mode('frame');
    if (!v.frame) {
      v.frame = document.createElement('iframe');
      v.frame.className = 'sv-frame'; v.frame.title = 'Google Street View';
      v.frame.setAttribute('allowfullscreen', ''); v.frame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade'); v.frame.loading = 'eager';
      v.el.insertBefore(v.frame, $v('.sv-top'));
    }
    v.frame.onload = () => S.cur === it && load(false);
    v.frame.src = `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(k)}&location=${it.ll[1].toFixed(6)},${it.ll[0].toFixed(6)}&fov=90&language=${AP.i18n.get()}&region=CH`;
    setTimeout(() => S.cur === it && load(false), 4000);
  }

  function renderStrip() {
    const v = ensureViewer(), s = $v('#svStrip'), L = S.list;
    v.el.classList.toggle('has-strip', L.length > 1);
    s.innerHTML = L.length > 1 ? L.map((x, i) => `<button class="sv-th${x === S.cur ? ' on' : ''}" data-i="${i}" title="${AP.esc(x.name || LABEL[x.kind] || 'Foto')}">${x.src === 'g' ? '<span class="g">G</span>' : x.thumb ? `<img src="${AP.esc(x.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="hide">` : `<span class="g">${AP.ic('camera', 18)}</span>`}<em style="background:${x.src === 'mly' && x.kind === 'street' ? COL.mly : COL[x.kind] || '#555'}">${LABEL[x.kind] || 'Foto'}</em>${x.src !== 'g' && x.d > 30 ? `<small>${fmtD(x.d)}</small>` : ''}</button>`).join('') : '';
  }

  const closeLayer = (fromPop) => S.close(fromPop);
  let camBack = null;
  S.openList = (list, i = 0, refLl = null) => {
    ensureViewer();
    if (viewer.el.classList.contains('hidden')) {
      AP.layerPush(closeLayer);
      const g = !AP.map.noGL && AP.map.gl;
      camBack = g && !S.on ? { center: g.getCenter(), zoom: g.getZoom(), pitch: g.getPitch(), bearing: g.getBearing(), view: AP.app?.view, key: JSON.stringify(AP.app?.params || {}) } : null;
    }
    S.refLl = refLl || S.refLl || null;
    S.list = list;
    S.cur = null;
    renderStrip();
    S._keepView = false;
    show(list[i]);
  };
  S.open = (f) => S.openList([pItem(f)], 0);

  async function step(rel) {
    const links = S.cur?.f?.links || [], l = links.find((x) => x.rel === rel);
    if (!l) {
      // keine Strassenbild-Serie: durch die Fotoliste blättern
      if (links.some((x) => x.rel === 'prev' || x.rel === 'next')) return;
      const to = S.list[S.list.indexOf(S.cur) + (rel === 'next' ? 1 : -1)];
      if (to) { S._keepView = false; show(to); }
      return;
    }
    load(true);
    const f = await AP.fetchJSON(l.href, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    if (!f) { load(false); AP.toast('Nächstes Foto nicht erreichbar'); return; }
    S._keepView = true;
    show(pItem(f));
  }

  S.close = (fromPop) => {
    if (!viewer || viewer.el.classList.contains('hidden')) return;
    if (fromPop !== true) AP.layerDone(closeLayer);
    viewer.el.classList.add('hidden');
    viewer.el.classList.remove('full');
    viewer.hud?.classList.add('hidden');
    viewer.rotMap = false;
    AP.$('#svRotMap', viewer.hud)?.classList.remove('on');
    document.body.classList.remove('sv-open', 'sv-full');
    if (viewer.frame) { viewer.frame.remove(); viewer.frame = null; }
    S.cur = null;
    if (marker) { marker.remove(); marker = null; }
    if (!AP.map.noGL && AP.map.gl) {
      const c = camBack; camBack = null;
      if (c && c.view === AP.app?.view && c.key === JSON.stringify(AP.app?.params || {})) AP.map.gl.easeTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, duration: 600 });
      else AP.map.gl.easeTo({ bearing: 0, padding: AP.map.padding?.() || { top: 20, right: 20, bottom: 20, left: 20 }, duration: 300 });
    }
  };

  // Ein Strassenbild aus einer Ortsansicht öffnen (id bekannt)
  S.openId = async (id) => {
    const f = await pById(id).catch(() => null);
    if (f) S.open(f); else AP.toast('Foto nicht erreichbar');
  };

  // ---------- Fotos aus der Gegend (Ortsansicht, Tour) ----------
  // «Nähe» je nach Bildart: Wikipedia/Wikidata-Bilder zeigen den Ort selbst, 360° und Drohnen sehen weit
  const nearLim = (x) => (x.wp || x.wd ? 6000 : x.kind === '360' || x.kind === 'drone' ? 7000 : 3500);
  // Namensschlüssel gegen Bildserien: ohne Zahlen, Akzente und Satzzeichen, erste drei Wörter
  const nameKey = (x) => {
    const s = String(x.wp || x.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
    return s.length >= 4 ? s : '';
  };
  // Auswahl für die Leiste: Abwechslung (höchstens 2 Fotos pro Fotograf und pro Namen), Nähe zuerst
  const pickList = (m, max, o) => {
    // höchstens 2 Fotos pro Fotograf in der Vorschau (keine 5 fast identischen Drohnenserien)
    // und höchstens 2 Bilder mit (fast) gleichem Namen («Zermatt 1», «Zermatt 2», …)
    const byWho = new Map(), byName = new Map();
    const all = [...m.values()].map((x) => (score(x, o), x)).sort(byScore).filter((x) => {
      if (S.use(x) > 4) return false; // Blume, Schild, Tier: gar nicht zeigen
      const nk = nameKey(x);
      if (nk) { const n = byName.get(nk) || 0; if (n >= 2) return false; byName.set(nk, n + 1); }
      const k = (x.who || '').toLowerCase().trim();
      if (!k || x.wp || x.qi) return true;
      const n = byWho.get(k) || 0;
      if (n >= 2) return false;
      byWho.set(k, n + 1);
      return true;
    });
    // Bilder aus der Nähe zuerst; weiter entfernte nur, wenn es in der Nähe zu wenige gibt
    const near = all.filter((x) => x.d < nearLim(x));
    return (near.length >= 12 ? near : near.concat(all.filter((x) => x.d >= nearLim(x)))).slice(0, max);
  };

  // 3.61: Fotoliste pro Ort einen Tag lang auf dem Gerät behalten (localStorage, übersteht einen Neustart der App).
  // Zweites Öffnen zeigt die Leiste sofort und ohne Netz; ohne Netz gelten auch ältere Listen (bis 7 Tage).
  const PH_LS = 'ap2_photos_v2', PH_TTL = 864e5, PH_KEEP = 7 * 864e5;
  let phDisk = null, phSaveT = 0;
  const phAll = () => {
    if (!phDisk) { try { phDisk = JSON.parse(localStorage.getItem(PH_LS) || '{}') || {}; } catch { phDisk = {}; } }
    return phDisk;
  };
  const phKey = (lls, hero) => {
    const s = lls.map((ll) => ll[0].toFixed(3) + ',' + ll[1].toFixed(3)).join(';') + (hero ? ':h' : '');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + lls.length;
  };
  const phGet = (k) => {
    const e = phAll()[k];
    if (!e || !Array.isArray(e[1]) || !e[1].length) return null;
    const age = Date.now() - e[0];
    return age < PH_TTL || (navigator.onLine === false && age < PH_KEEP) ? e[1] : null;
  };
  const phPut = (k, list) => {
    const d = phAll();
    // nur einfache Felder speichern (Panoramax-Objekte usw. weglassen)
    d[k] = [Date.now(), list.map((x) => { const o = {}; for (const f of ['src', 'id', 'll', 'kind', 'qi', 'wp', 'wpLang', 'wd', 'name', 'w', 'h', 'url', 'th', 'page', 'dir', 'who', 'lic', 'date', 'thumb', 'd', 'nix']) if (x[f] != null) o[f] = x[f]; return o; })];
    clearTimeout(phSaveT);
    phSaveT = setTimeout(() => {
      try {
        const ent = Object.entries(d).filter((e) => Date.now() - e[1][0] < PH_KEEP).sort((a, b) => b[1][0] - a[1][0]).slice(0, 30);
        phDisk = Object.fromEntries(ent);
        localStorage.setItem(PH_LS, JSON.stringify(phDisk));
      } catch { try { phDisk = {}; localStorage.removeItem(PH_LS); } catch {} }
    }, 800);
  };
  // Datensparmodus oder langsames Netz: keine schärferen Bilder nachladen und nichts vorab holen
  const slowNet = () => { const c = navigator.connection; return !!(c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || ''))); };

  // Fotos sammeln: alle Quellen gleichzeitig, jede meldet ihre Bilder sofort (onAdd). Grösserer Umkreis (3 und 8 km) nur, wenn zu wenig da ist.
  // Jede Quelle hat ein weiches Zeitlimit von 3 s: eine langsame Quelle hält weder die anderen noch den grösseren Umkreis auf.
  const SOFT = 3000;
  const soft = (p) => Promise.race([p, new Promise((r) => setTimeout(r, SOFT))]);
  function collect(lls, want, onAdd, prio) {
    const O = { prio, timeout: 8000 };
    return Promise.all(lls.map(async (ll, i) => {
      const mine = new Set();
      const addP = (arr) => { (arr || []).forEach((x) => mine.add(x.id)); onAdd(arr); };
      const c1 = cNear(ll, 1000, 50, O).then(addP);
      const w = i < 4 ? wNear(ll, 6000, true, { ...O, onPart: addP }).then(addP).catch(() => {}) : null;
      const sp = cSpecial(ll, O).then(onAdd).catch(() => {});
      const dn = i < 4 ? dNear(ll, 6000, O).then(onAdd).catch(() => {}) : null;
      const qn = i < 3 ? qNear(ll, 6, O).then(addP) : null;
      await soft(Promise.all([c1, w, qn]));
      if (mine.size < want) {
        await soft(cNear(ll, 3000, 50, O).then(addP));
        if (mine.size < want / 2) await soft(cNear(ll, 8000, 50, O).then(addP));
      }
      await Promise.all([c1, w, sp, dn, qn]);
    })).catch(() => {});
  }
  const distTo = (lls, x) => Math.min(...lls.map((ll) => AP.dist(ll, x.ll)));

  S.fillStrip = async (box, lls, title = 'Fotos aus der Gegend', opt = {}) => {
    if (!box) return;
    lls = (Array.isArray(lls?.[0]) ? lls : [lls]).filter(Boolean);
    if (!lls.length) return;
    const hero = !!opt.hero, max = hero ? 24 : 18;
    const key = phKey(lls, hero);
    const m = new Map();
    let list = [];
    // Kacheln bleiben bestehen (nach id), neue Bilder werden eingefügt statt alles neu zu zeichnen: kein Springen, kein Neuladen
    const els = new Map(), bad = new Set();
    let wrap = null, foot = null, made = 0;
    const cssW = (i) => (hero ? (i === 0 ? 236 : 225) : 126);
    const badge = (x) => (x.kind !== 'foto' ? `<em style="background:${COL[x.kind]}">${LABEL[x.kind]}</em>` : '');
    // schärfere Version erst, wenn die kleine Vorschau da ist (und nur, wenn der Bildschirm sie braucht)
    const sharpen = (img, x, w) => {
      if (x.src !== 'cm' || slowNet()) return;
      const u = size(x, Math.min(w > 230 ? 960 : 500, WS.find((s) => s >= w * dpr()) || 960));
      if (!u || u === img.getAttribute('src')) return;
      const pre = new Image();
      pre.referrerPolicy = 'no-referrer';
      pre.decoding = 'async';
      pre.onload = () => { if (img.isConnected) img.src = u; };
      pre.src = u;
    };
    const tile = (x, pos) => {
      const t = document.createElement('template');
      const w = cssW(pos);
      // die ersten 4 Bilder sofort laden (das erste mit hoher Priorität), die übrigen erst beim Hinwischen
      const ld = pos === 0 ? 'fetchpriority="high"' : pos < 4 ? 'loading="eager"' : 'loading="lazy"';
      const src = x.src === 'cm' ? size(x, 330) : x.thumb;
      t.innerHTML = hero
        ? `<button class="phh${pos === 0 ? ' big' : ''}" title="${AP.esc(x.wp || x.name || 'Foto')}"><img src="${AP.esc(src)}" alt="" ${ld} decoding="async" referrerpolicy="no-referrer" data-err="rmp">${badge(x)}${x.who ? `<small>${AP.esc(x.who.slice(0, 32))}</small>` : ''}</button>`
        : `<button class="ph" title="${AP.esc(x.wp || x.name || 'Foto')}"><img src="${AP.esc(src)}" alt="" ${ld} decoding="async" referrerpolicy="no-referrer" data-err="rmp">${badge(x)}</button>`;
      const b = t.content.firstElementChild, img = b.querySelector('img');
      if (img) {
        img.addEventListener('error', () => { bad.add(x.id); setTimeout(paint, 60); }, { once: true }); // kaputtes Bild: Kachel entfällt (data-err), nicht wieder einfügen
        if (img.complete && img.naturalWidth) sharpen(img, x, w);
        else img.addEventListener('load', () => sharpen(img, x, w), { once: true });
      }
      return b;
    };
    // wie viele Kacheln gerade zu sehen sind: diese behalten ihren Platz
    const visN = () => {
      if (!wrap) return 0;
      const r = wrap.getBoundingClientRect().right;
      let n = 0;
      for (const c of wrap.children) { if (c.classList.contains('more')) break; if (c.getBoundingClientRect().left < r) n++; else break; }
      return n;
    };
    const paint = () => {
      if (!box.isConnected) return;
      const want = pickList(m, max, { words: words(opt.names || []), winter: AP.settings?.season === 'winter' }).filter((x) => !bad.has(x.id));
      if (!want.length && !list.length) return;
      const lock = Math.min(list.length, Math.max(hero ? 3 : 4, visN()));
      const keep = list.slice(0, lock).filter((x) => m.has(x.id) && !bad.has(x.id));
      const ids = new Set(keep.map((x) => x.id));
      list = keep.concat(want.filter((x) => !ids.has(x.id))).slice(0, max);
      // kein einziges Bild geladen (kein Netz, Quelle gesperrt): Leiste ganz weg statt «Alle 0 Fotos»
      if (!list.length) { box.innerHTML = ''; wrap = null; els.clear(); return; }
      if (!wrap) {
        if (hero) {
          box.innerHTML = '<div class="ph-hero"></div>';
          wrap = box.firstElementChild;
          foot = document.createElement('button');
          foot.className = 'phh more';
          foot.dataset.all = '1';
          wrap.appendChild(foot);
        } else {
          box.innerHTML = `<div class="label">${AP.ic('camera', 16)} ${AP.esc(title)}</div><div class="ph-strip"></div><p class="muted" style="font-size:11.5px;margin:6px 0 0"></p>`;
          wrap = box.querySelector('.ph-strip');
          foot = box.querySelector('p');
        }
      }
      const live = new Set(list.map((x) => x.id));
      els.forEach((el, id) => { if (!live.has(id)) { el.remove(); els.delete(id); } });
      list.forEach((x, i) => {
        let el = els.get(x.id);
        if (!el) { el = tile(x, made++); els.set(x.id, el); }
        el.dataset.i = String(i);
        const at = wrap.children[i];
        if (at !== el) wrap.insertBefore(el, at || (hero ? foot : null));
      });
      if (hero) {
        foot.setAttribute('aria-label', list.length === 1 ? 'Foto gross zeigen' : `Alle ${list.length} Fotos als Raster zeigen`);
        foot.innerHTML = `${AP.ic('grid', 22)}<b>${list.length === 1 ? 'Foto gross' : `Alle ${list.length} Fotos`}</b><small>Wikipedia und Commons</small>`;
        if (foot !== wrap.lastElementChild) wrap.appendChild(foot);
      } else {
        const n360 = list.filter((x) => x.kind === '360').length, nDr = list.filter((x) => x.kind === 'drone').length;
        foot.textContent = `${[n360 && n360 + '× 360°', nDr && nDr + '× Drohne'].filter(Boolean).join(', ')}${n360 || nDr ? ' · ' : ''}Freie Fotos von Wikipedia, Wikidata und Wikimedia Commons. Antippen zum Ansehen.`;
      }
    };
    box.onclick = (e) => { const b = e.target.closest('.ph, .phh'); if (!b || !list.length) return; if (b.dataset.all) S.gallery(list, title); else S.openList(list, +b.dataset.i || 0, lls[0] || null); };

    // Schon einmal geladen (heute): sofort zeigen, ohne Netz
    const hit = phGet(key);
    if (hit) {
      hit.forEach((x) => { m.set(x.id, x); if (x.src === 'cm' && !cms.has(x.id)) cms.set(x.id, x); });
      paint();
      return;
    }
    if (hero) {
      box.innerHTML = '<div class="ph-hero"><div class="phh sk"></div><div class="phh sk"></div></div>';
      // Kommt nach 8 Sekunden kein Bild, verschwindet der graue Platzhalter. Spätere Bilder erscheinen trotzdem.
      setTimeout(() => { if (!list.length && box.isConnected && box.querySelector('.sk')) box.innerHTML = ''; }, 8000);
    }
    // Erste Bilder zeigen, sobald die erste Quelle antwortet (kurz sammeln, damit vorne ein gutes Bild steht), danach schrittweise einfügen
    let raf = 0, first = 0;
    const schedule = () => {
      if (raf) return;
      if (!list.length && !first) { first = setTimeout(() => { first = -1; schedule(); }, 350); return; }
      if (first > 0) return;
      raf = requestAnimationFrame(() => { raf = 0; paint(); });
    };
    const add = (arr) => {
      let n = 0;
      (arr || []).forEach((x) => { const d = distTo(lls, x); if (d < 8500) { m.set(x.id, Object.assign(x, { d })); n++; } });
      if (n) schedule();
    };
    // Ortsansicht: bis 24 Bilder pro Punkt suchen; Tour (mehrere Punkte): pro Punkt weniger, dafür überall entlang
    const want = lls.length > 1 ? 10 : max;
    await collect(lls, want, add, true);
    if (first > 0) { clearTimeout(first); first = -1; }
    paint();
    if (list.length >= 6) phPut(key, list);
    if (!m.size && box.isConnected) {
      // nichts gekommen (z. B. kurz gedrosselt oder offline): einmal später nochmals versuchen
      if (!opt.again) setTimeout(() => box.isConnected && S.fillStrip(box, lls, title, { ...opt, again: true }), 3500);
      else box.innerHTML = '';
    }
  };

  // Vorab holen: Fotoliste eines Orts, der gerade in einer Liste zu sehen ist, im Leerlauf laden (höchstens 2 gleichzeitig).
  // Nicht bei Datensparmodus oder langsamem Netz. Danach öffnet die Ortsansicht ihre Fotos sofort aus dem Speicher.
  const pfQ = [], pfOn = new Set();
  let pfRun = 0;
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1200));
  const pfNext = () => {
    while (pfRun < 2 && pfQ.length) {
      const { ll, key } = pfQ.shift();
      pfRun++;
      idle(async () => {
        try {
          if (!phGet(key) && !slowNet() && navigator.onLine !== false) {
            const m = new Map();
            await collect([ll], 24, (arr) => (arr || []).forEach((x) => { const d = AP.dist(ll, x.ll); if (d < 8500) m.set(x.id, Object.assign(x, { d })); }), false);
            const list = pickList(m, 24);
            if (list.length >= 6) phPut(key, list);
          }
        } catch {}
        pfRun--;
        pfNext();
      });
    }
  };
  S.prefetch = (ll) => {
    if (!Array.isArray(ll) || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1]) || slowNet() || navigator.onLine === false) return;
    const key = phKey([ll], true);
    if (pfOn.has(key) || phGet(key)) return;
    pfOn.add(key);
    pfQ.push({ ll, key });
    if (pfQ.length > 4) pfOn.delete(pfQ.shift().key); // nur die zuletzt sichtbaren
    pfNext();
  };

  // Alle Fotos als Raster; Antippen öffnet das Bild im Betrachter
  S.gallery = (list, title = 'Fotos') => {
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(title)} (${list.length})</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="ph-grid">${list.map((x, i) => `<button data-i="${i}" aria-label="${AP.esc(x.wp || x.name)}${x.who ? ', Foto: ' + AP.esc(x.who) : ''}"><img src="${AP.esc(x.thumb || x.th)}"${imgSet(x, 160, 960)} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-err="rmp"></button>`).join('')}</div>
      <p class="muted" style="font-size:11.5px;margin:8px 0 0">Freie Fotos von Wikipedia, Wikidata und Wikimedia Commons. Urheber und Lizenz stehen beim Bild.</p>`, (c, close) => {
      AP.$$('.ph-grid button', c).forEach((b) => (b.onclick = () => { close(); S.openList(list, +b.dataset.i); }));
    });
  };

  // ---------- Vorschaubilder direkt auf der Karte (sofort aus Cache, dann schrittweise, beste Bilder zuerst) ----------
  const tm = new Map(); let tmTok = 0, tmPick = [];
  const KPRI = { 360: 0, drone: 1, wide: 2, foto: 3 };
  function clearThumbs() { tm.forEach((mk) => mk.remove()); tm.clear(); tmPick = []; }
  function paintThumbs(g, b) {
    const W = g.getContainer().clientWidth, H = g.getContainer().clientHeight;
    const qScore = (x) => (x.wp ? -40 : x.wd ? -25 : 0) + (x.qi ? -30 : 0) + (KPRI[x.kind] ?? 3) * 8 + (x.w && x.h && x.w > x.h * 1.15 ? -6 : 6) + (RXOLD.test(x.name || '') ? 60 : 0);
    const cand = [...cms.values()].filter((x) => x.th && b.contains(x.ll)).map((x) => ({ x, p: g.project(x.ll), qs: qScore(x) }))
      .filter((o) => o.p.x > 24 && o.p.x < W - 24 && o.p.y > 70 && o.p.y < H - 40)
      .sort((a, d) => a.qs - d.qs || Math.hypot(a.p.x - W / 2, a.p.y - H / 2) - Math.hypot(d.p.x - W / 2, d.p.y - H / 2));
    const cell = AP.map.mobile ? 78 : 92, used = new Set(), byWho = new Map(), pick = [];
    for (const o of cand) {
      const k = Math.floor(o.p.x / cell) + ':' + Math.floor(o.p.y / cell);
      if (used.has(k)) continue;
      const wKey = (o.x.who || '').toLowerCase().trim();
      if (wKey && !o.x.wp && !o.x.qi && (byWho.get(wKey) || 0) >= 2) continue;
      used.add(k); if (wKey) byWho.set(wKey, (byWho.get(wKey) || 0) + 1);
      pick.push(o.x);
      if (pick.length >= (AP.map.mobile ? 14 : 24)) break;
    }
    tmPick = pick;
    const ids = new Set(pick.map((x) => x.id));
    for (const [id, mk] of tm) if (!ids.has(id)) { mk.remove(); tm.delete(id); }
    for (const x of pick) {
      if (tm.has(x.id)) continue;
      const el = document.createElement('div'); el.className = 'ph-pin-w';
      el.innerHTML = `<button type="button" class="ph-pin" style="--c:${COL[x.kind] || '#fff'}" aria-label="${AP.esc((LABEL[x.kind] || 'Foto') + ': ' + (x.wp || x.name || 'Ort'))}"><img src="${AP.esc(size(x, 250) || x.thumb)}" alt="" fetchpriority="high" decoding="async" referrerpolicy="no-referrer">${x.kind === '360' || x.kind === 'drone' ? `<em>${LABEL[x.kind]}</em>` : ''}</button>`;
      const im = el.querySelector('img');
      im.onload = () => im.classList.add('ok');
      if (im.complete && im.naturalWidth) im.classList.add('ok');
      im.onerror = () => { if (!im.dataset.fb && x.th && im.src !== x.th) { im.dataset.fb = '1'; im.src = x.th; } else el.remove(); };
      el.addEventListener('click', (e) => { e.stopPropagation(); const l = tmPick.length ? tmPick : [x]; const i = l.indexOf(x); const c = g.getCenter(); S.openList(i >= 0 ? l : [x], Math.max(0, i), [c.lng, c.lat]); });
      tm.set(x.id, new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(x.ll).addTo(g));
    }
  }
  async function cThumbs() {
    const g = AP.map.gl;
    if (!S.on || AP.map.noGL || !g || g.getZoom() < 12.0) { tmTok++; return clearThumbs(); }
    const tok = ++tmTok;
    const ll = AP.map.visCenter(), b = g.getBounds();
    const r = Math.max(300, Math.min(10000, AP.dist(ll, [b.getEast(), b.getNorth()])));
    // 1. Sofort bereits geladene Qualitätsbilder anzeigen (0 ms)
    paintThumbs(g, b);
    // 2. Wikipedia-Titelbilder (beste Bilder!) und nahe Commons-Bilder schrittweise nachzeichnen, sobald sie ankommen
    const upd = () => { if (tok === tmTok && S.on) paintThumbs(g, g.getBounds()); };
    await Promise.all([wNear(ll, Math.min(10000, Math.max(3000, r)), false).then(upd).catch(() => {}), cNear(ll, r, 45).then(upd).catch(() => {})]);
  }
  S.thumbs = cThumbs;

  // ---------- Eigene Schlüssel: Google Street View und Mapillary ----------
  S.settings = (done) => {
    const g = S.gKey(), m = S.mKey();
    AP.modal(`<h2 style="margin:0 0 6px">Fotos und Strassenbilder</h2><p class="muted" style="margin:0 0 8px">Ohne Einstellung zeigt die App freie Bilder von Panoramax und Wikimedia Commons. Optional: eigene Schlüssel für Google Street View und Mapillary.</p>
      <p class="muted" style="font-size:13px;margin:0 0 12px">Panoramax und Wikimedia Commons (Fotos, 360°, Drohnen) gehen ohne alles. Für Google Street View in der App und für Mapillary braucht es je einen eigenen, kostenlosen Schlüssel. Ohne Schlüssel öffnet der Knopf «G» einfach Google Maps.</p>
      <label class="muted" style="font-size:13px" for="gKeyIn">Google-Maps-Schlüssel (Maps Embed API)</label>
      <input id="gKeyIn" class="search" type="password" autocomplete="off" placeholder="AIza…" value="${AP.esc(g)}" style="width:100%;margin:4px 0 4px">
      <p class="muted" style="font-size:12px;margin:0 0 12px">Auf <a href="https://console.cloud.google.com/apis/library/maps-embed-backend.googleapis.com" target="_blank" rel="noopener">console.cloud.google.com</a> ein Projekt anlegen, «Maps Embed API» aktivieren und unter «Anmeldedaten» einen API-Schlüssel erstellen. Die Embed API ist gratis und ohne Limit, Google verlangt aber ein Rechnungskonto. Tipp: Schlüssel nur für die Maps Embed API freigeben.</p>
      <label class="muted" style="font-size:13px" for="mKeyIn">Mapillary-Zugangsschlüssel (Client Token)</label>
      <input id="mKeyIn" class="search" type="password" autocomplete="off" placeholder="MLY|…" value="${AP.esc(m)}" style="width:100%;margin:4px 0 4px">
      <p class="muted" style="font-size:12px;margin:0 0 14px">Auf <a href="https://www.mapillary.com/dashboard/developers" target="_blank" rel="noopener">mapillary.com/dashboard/developers</a> eine App registrieren (gratis) und den «Client Token» kopieren.</p>
      <p class="muted" style="font-size:12px;margin:0 0 14px">Die Schlüssel bleiben nur auf diesem Gerät gespeichert.</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="kSave">Speichern</button><button class="btn ghost" data-close>Abbrechen</button></div>`, (c, close) => {
      AP.$('#kSave', c).onclick = () => {
        const gv = AP.$('#gKeyIn', c).value.trim(), mv = AP.$('#mKeyIn', c).value.trim();
        if (gv && !/^AIza[0-9A-Za-z_-]{20,}$/.test(gv)) { AP.toast('Ein Google-Schlüssel beginnt mit AIza'); return; }
        if (mv && !/^MLY\|/.test(mv)) { AP.toast('Ein Mapillary-Schlüssel beginnt mit MLY|'); return; }
        AP.store.set('gKey', gv); AP.store.set('mlyKey', mv);
        addMly();
        close();
        AP.toast(gv ? 'Google Street View ist eingeschaltet' : 'Gespeichert');
        done && done();
      };
    });
  };

  // ---------- Knopf: antippen = Modus, ziehen = direkt fallen lassen ----------
  function initBtn() {
    const b = AP.$('#btnStreet'); if (!b) return;
    b.innerHTML = MAN; b.title = 'Fotos und Strassenbilder';
    let drag = null;
    b.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, ghost: null }; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) {
        drag.moved = true; drag.ghost = document.createElement('div'); drag.ghost.className = 'sv-ghost'; drag.ghost.innerHTML = MAN; document.body.appendChild(drag.ghost);
        if (!S.on) S.toggle(true);
      }
      if (drag.ghost) { drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px'; }
    });
    b.addEventListener('pointerup', (e) => {
      const d = drag; drag = null; if (!d) return;
      if (d.ghost) {
        d.ghost.remove();
        const r = AP.$('#map').getBoundingClientRect();
        if (!AP.map.noGL && e.clientX > r.left && e.clientY > r.top) { const pt = { x: e.clientX - r.left, y: e.clientY - r.top }; const p = AP.map.gl.unproject([pt.x, pt.y]); S.at([p.lng, p.lat], pt); }
      } else S.toggle();
    });
    b.addEventListener('pointercancel', () => { if (drag?.ghost) drag.ghost.remove(); drag = null; });
  }

  AP.on('map:ready', () => {
    addLayers();
    if (AP.map.noGL) return;
    AP.map.gl.on('style.load', addLayers);
    AP.map.gl.on('rotate', () => { if (S.cur) dirMarker(); });
    AP.map.gl.on('moveend', () => { if (!S.on) return; clearTimeout(viewT); viewT = setTimeout(() => { cView(); cThumbs(); }, 120); });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBtn); else initBtn();
})();
