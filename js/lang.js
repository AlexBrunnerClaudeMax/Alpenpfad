/* All in Alps Mehrsprachigkeit (Deutsch CH, Français, Italiano, English)
   Standard ist Deutsch (0 Overhead). Beim Wechsel auf FR/IT/EN werden alle sichtbaren
   UI-Texte, Reiter, Karten-Ebenen, Profil-, Pro- und Wetter-Begriffe sofort übersetzt
   und beim Zurückwechseln auf Deutsch verlustfrei wiederhergestellt. */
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

  // Exakte UI-Begriffe: [fr, it, en]
  const DICT = {
    // Haupt-Reiter & Navigation
    'Entdecken': ['Explorer', 'Esplora', 'Discover'],
    'Karte': ['Carte', 'Mappa', 'Map'],
    'Wetter': ['Météo', 'Meteo', 'Weather'],
    'Profil': ['Profil', 'Profilo', 'Profile'],
    'Winter': ['Hiver', 'Inverno', 'Winter'],
    'Sommer': ['Été', 'Estate', 'Summer'],
    'Berg-KI': ['IA Alpine', 'IA Alpina', 'Mountain AI'],
    'Zurück': ['Retour', 'Indietro', 'Back'],
    'Schliessen': ['Fermer', 'Chiudi', 'Close'],
    'Speichern': ['Enregistrer', 'Salva', 'Save'],
    'Abbrechen': ['Annuler', 'Annulla', 'Cancel'],
    'Suchen': ['Rechercher', 'Cerca', 'Search'],
    'Ort suchen': ['Chercher un lieu', 'Cerca un luogo', 'Search place'],
    'Ort, Gipfel oder Tour': ['Lieu, sommet ou rando', 'Luogo, vetta o gita', 'Place, peak or tour'],
    'Mein Standort': ['Ma position', 'La mia posizione', 'My location'],
    'Weiter': ['Continuer', 'Continua', 'Continue'],
    'Ansehen': ['Voir', 'Vedi', 'View'],
    'Teilen': ['Partager', 'Condividi', 'Share'],
    'Entfernen': ['Supprimer', 'Rimuovi', 'Remove'],
    'Nochmals': ['Réessayer', 'Riprova', 'Retry'],
    'Nochmals versuchen': ['Réessayer', 'Riprova', 'Try again'],

    // Entdecken & Filter
    'Heute': ["Aujourd'hui", 'Oggi', 'Today'],
    'Morgen': ['Demain', 'Domani', 'Tomorrow'],
    'Touren': ['Randos', 'Gite', 'Tours'],
    'Tour': ['Rando', 'Gita', 'Tour'],
    'Hütten': ['Cabanes', 'Capanne', 'Huts'],
    'Ausflugsziele': ['Excursions', 'Mete', 'Sights'],
    'Rundtour': ['Boucle', 'Anello', 'Loop'],
    'Hin & zurück': ['Aller-retour', 'Andata e ritorno', 'Out & back'],
    'Schneeschuh': ['Raquettes', 'Ciaspole', 'Snowshoe'],
    'Skitour': ['Ski de rando', 'Scialpinismo', 'Ski tour'],
    'Skitouren': ['Ski de rando', 'Scialpinismo', 'Ski tours'],
    'Winterwandern': ['Rando hivernale', 'Escursione invernale', 'Winter hiking'],
    'Wandern': ['Randonnée', 'Escursionismo', 'Hiking'],
    'Bergwandern': ['Rando alpine', 'Escursionismo alpino', 'Mountain hiking'],
    'Alles': ['Tout', 'Tutto', 'All'],
    'Startort': ['Point de départ', 'Partenza', 'Start location'],
    'Startort wählen': ['Choisir le départ', 'Scegli partenza', 'Choose start'],
    'Ganze Schweiz': ['Toute la Suisse', 'Tutta la Svizzera', 'All of Switzerland'],
    'Filter zurücksetzen': ['Réinitialiser', 'Reimposta filtri', 'Reset filters'],
    'Zur Tour': ['Voir la rando', 'Vai alla gita', 'Open tour'],

    // Karte & Ebenen
    'Modern': ['Moderne', 'Moderna', 'Modern'],
    'Einfach und klar': ['Simple et clair', 'Semplice e chiara', 'Clean and clear'],
    'Luftbild': ['Photo aérienne', 'Foto aerea', 'Aerial'],
    'Foto von oben': ['Vue du dessus', 'Vista dall’alto', 'Satellite view'],
    'Landeskarte': ['Carte nationale', 'Carta nazionale', 'Topo map'],
    'Wanderkarte': ['Carte de rando', 'Carta escursionistica', 'Hiking map'],
    'Touren hier zeigen': ['Afficher les randos ici', 'Mostra gite qui', 'Show tours here'],
    'Touren ausblenden': ['Masquer les randos', 'Nascondi gite', 'Hide tours'],
    'Auf der Karte zeigen': ['Afficher sur la carte', 'Mostra sulla mappa', 'Show on map'],
    'Winterwege': ['Sentiers hiver', 'Sentieri inverno', 'Winter trails'],
    'Wanderwege': ['Sentiers pédestres', 'Sentieri escursionistici', 'Hiking trails'],
    'Bahn und Bus': ['Train et bus', 'Treno e bus', 'Train & bus'],
    'Haltestellen': ['Arrêts', 'Fermate', 'Stops'],
    'Lawinen': ['Avalanches', 'Valanghe', 'Avalanches'],
    'Bulletin des SLF': ['Bulletin du SLF', 'Bollettino SLF', 'SLF bulletin'],
    'Regenradar': ['Radar pluie', 'Radar pioggia', 'Rain radar'],
    'Jetzt und 48 Stunden': ['Actuel et 48 heures', 'Ora e 48 ore', 'Live & 48 hours'],
    'Wolken': ['Nuages', 'Nuvole', 'Clouds'],
    'Prognose 48 Stunden': ['Prévision 48 heures', 'Previsione 48 ore', '48-hour forecast'],
    'Nebel': ['Brouillard', 'Nebbia', 'Fog'],
    'Wo er liegt': ['Où il se trouve', 'Dove si trova', 'Where it lies'],
    'Schneehöhe': ['Hauteur de neige', 'Altezza neve', 'Snow depth'],
    'Gemessen und geschätzt': ['Mesuré et estimé', 'Misurata e stimata', 'Measured & estimated'],
    'Steile Hänge': ['Pentes raides', 'Pendii ripidi', 'Steep slopes'],
    'Über 30 Grad': ['Plus de 30 degrés', 'Oltre 30 gradi', 'Over 30 degrees'],
    'Wildruhezonen': ['Zones de tranquillité', 'Zone di tranquillità', 'Wildlife zones'],
    'Schutz für Wildtiere': ['Protection de la faune', 'Tutela della fauna', 'Wildlife protection'],
    'Skigebiete': ['Domaines skiables', 'Comprensori sciistici', 'Ski resorts'],
    'Pistenplan': ['Plan des pistes', 'Mappa piste', 'Piste map'],
    'Webcams': ['Webcams', 'Webcam', 'Webcams'],
    'Mehr Ebenen': ['Plus de couches', 'Altri livelli', 'More layers'],
    'Winterwege einzeln wählen': ['Choisir les sentiers hiver', 'Scegli sentieri invernali', 'Select winter trails'],
    'Was bedeuten die Farben?': ['Signification des couleurs', 'Significato dei colori', 'What do the colors mean?'],
    'Legende zur Karte': ['Légende de la carte', 'Legenda della mappa', 'Map legend'],
    'Legende': ['Légende', 'Legenda', 'Legend'],
    'Route zeichnen': ['Tracer un itinéraire', 'Disegna percorso', 'Draw route'],
    'Eigene Tour planen': ['Planifier sa rando', 'Pianifica la tua gita', 'Plan your own tour'],
    'Offline speichern': ['Enregistrer hors ligne', 'Salva offline', 'Save offline'],
    'Diesen Ausschnitt': ['Cette zone', 'Questa zona', 'This area'],
    'Karte zeigen': ['Voir la carte', 'Mostra mappa', 'Show map'],
    'Tippe auf die Karte oder wähle einen Ort.': ['Touche la carte ou choisis un lieu.', 'Tocca la mappa o scegli un luogo.', 'Tap the map or choose a place.'],

    // Profil, Sammlung, Erfolge, Freunde, Einstellungen
    'Unterwegs': ['En route', 'In giro', 'Active'],
    'Sammlung': ['Collection', 'Raccolta', 'Collection'],
    'Notruf': ['Urgence', 'Emergenza', 'Emergency'],
    'Logbuch': ['Carnet', 'Diario', 'Logbook'],
    'Konto (freiwillig)': ['Compte (facultatif)', 'Account (facoltativo)', 'Account (optional)'],
    'Konto und Sicherung': ['Compte et sauvegarde', 'Account e backup', 'Account & backup'],
    'Konto erstellen': ['Créer un compte', 'Crea account', 'Create account'],
    'Ich habe schon ein Konto': ['J’ai déjà un compte', 'Ho già un account', 'I already have an account'],
    'Tour eintragen': ['Ajouter une rando', 'Aggiungi gita', 'Add a tour'],
    'Als gemacht eintragen': ['Marquer comme faite', 'Segna come fatta', 'Mark as done'],
    'Freunden zeigen': ['Montrer aux amis', 'Mostra agli amici', 'Show to friends'],
    'Geteilt': ['Partagé', 'Condivisa', 'Shared'],
    'Einladen': ['Inviter', 'Invita', 'Invite'],
    'Annehmen': ['Accepter', 'Accetta', 'Accept'],
    'Ziel ändern': ['Modifier l’objectif', 'Cambia obiettivo', 'Change goal'],
    'Jetzt sichern': ['Sauvegarder', 'Salva ora', 'Back up now'],
    'Erfolge': ['Succès', 'Traguardi', 'Stats'],
    'Freunde': ['Amis', 'Amici', 'Friends'],
    'App': ['App', 'App', 'App'],
    'Sprache': ['Langue', 'Lingua', 'Language'],
    'Meine Schweiz': ['Ma Suisse', 'La mia Svizzera', 'My Switzerland'],
    'Login (optional)': ['Connexion (optionnel)', 'Accesso (opzionale)', 'Sign in (optional)'],
    'Konto aktiv': ['Compte actif', 'Account attivo', 'Account active'],
    'Konto': ['Compte', 'Account', 'Account'],
    'Anmelden': ['Connexion', 'Accedi', 'Sign in'],
    'Ohne Login unterwegs': ['En mode sans connexion', 'Senza accesso', 'Using without sign-in'],
    'Profil bearbeiten': ['Modifier le profil', 'Modifica profilo', 'Edit profile'],
    'Tour aufzeichnen': ['Enregistrer une rando', 'Registra gita', 'Record tour'],
    'Tour suchen': ['Chercher une rando', 'Cerca gita', 'Find tour'],
    'Merkliste': ['Favoris', 'Preferiti', 'Saved'],
    'Eigene Routen': ['Mes itinéraires', 'I miei percorsi', 'My routes'],
    'Für Funkloch gespeichert': ['Enregistré hors ligne', 'Salvato offline', 'Saved offline'],
    'GPX von Uhr laden': ['Importer GPX (montre)', 'Importa GPX (orologio)', 'Import GPX from watch'],
    'Story-Bild': ['Image Story', 'Immagine Story', 'Story image'],
    'Strava / Uhr': ['Strava / Montre', 'Strava / Orologio', 'Strava / Watch'],
    'Foto': ['Photo', 'Foto', 'Photo'],
    'Letzte 6 Monate': ['6 derniers mois', 'Ultimi 6 mesi', 'Last 6 months'],
    'Schweizer Wandergebiete': ['Régions de rando suisses', 'Regioni escursionistiche', 'Swiss hiking regions'],
    'Aktivitäten deiner Freunde': ['Activités de tes amis', 'Attività dei tuoi amici', 'Friends activity'],
    'Bergfreunde entdecken': ['Découvrir des amis', 'Scopri amici di montagna', 'Discover mountain friends'],
    'Einladungs-Link teilen': ['Partager le lien d’invitation', 'Condividi link invito', 'Share invite link'],
    'Folgen': ['Suivre', 'Segui', 'Follow'],
    'Entfolgen': ['Ne plus suivre', 'Smetti di seguire', 'Unfollow'],
    'Applaus': ['Bravo', 'Applauso', 'Kudos'],
    'Touren dort ansehen': ['Voir les randos là-bas', 'Vedi gite lì', 'View tours there'],
    'Können und Anreise': ['Niveau et trajet', 'Livello e viaggio', 'Level & travel'],
    'App aufs Handy': ['App sur le téléphone', 'App sul telefono', 'Get mobile app'],
    'Sichern und übertragen': ['Sauvegarder et transférer', 'Backup e trasferimento', 'Backup & transfer'],
    'Weitere Einstellungen': ['Plus de réglages', 'Altre impostazioni', 'More settings'],
    'Fotos und Street View': ['Photos et Street View', 'Foto e Street View', 'Photos & Street View'],
    'Hohe Kartenschärfe': ['Haute netteté de la carte', 'Alta nitidezza mappa', 'High map sharpness'],
    'Display wachhalten': ['Garder l’écran allumé', 'Mantieni schermo acceso', 'Keep screen awake'],
    'Impressum, Datenschutz, Haftung': ['Mentions, confidentialité', 'Note legali e privacy', 'Imprint, privacy, terms'],
    'Hilfe': ['Aide', 'Aiuto', 'Help'],
    'Fragen und Antworten, kurze Einführung': ['FAQ et courte introduction', 'Domande e breve guida', 'FAQ & quick intro'],
    'Zeit': ['Temps', 'Tempo', 'Time'],
    'Saison-Ziel': ['Objectif saison', 'Obiettivo stagione', 'Season goal'],

    // Pro
    'All in Alps Pro': ['All in Alps Pro', 'All in Alps Pro', 'All in Alps Pro'],
    '7 Tage gratis testen': ['Essai gratuit 7 jours', 'Prova gratis 7 giorni', 'Try 7 days free'],
    'Mit Pro freischalten': ['Débloquer avec Pro', 'Sblocca con Pro', 'Unlock with Pro'],
    'Auf Gratis wechseln (Test)': ['Passer en gratuit (test)', 'Passa a gratis (test)', 'Switch to Free (test)'],
    'Tester- oder Promo-Code einlösen': ['Utiliser un code promo / test', 'Usa un codice promo / test', 'Redeem tester or promo code'],
    'Einlösen': ['Valider', 'Riscatta', 'Redeem'],
    'Kompletter ÖV-Tagesplan & Preise': ['Plan TP complet & prix', 'Piano TP completo e prezzi', 'Full transit dayplan & prices']
  };

  const origText = new WeakMap();
  const origAttr = new WeakMap();
  let cur = AP.store.get(KEY, 'de');
  if (!I.LANGS.some((l) => l.id === cur)) cur = 'de';
  document.documentElement.lang = cur === 'de' ? 'de-CH' : cur;

  const langIdx = (l) => (l === 'fr' ? 0 : l === 'it' ? 1 : l === 'en' ? 2 : -1);

  I.get = () => cur;
  I.t = (str, lang = cur) => {
    const idx = langIdx(lang);
    if (idx < 0 || !str) return str;
    const raw = String(str);
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    const clean = trimmed.replace(/\u00AD/g, '');
    const hit = DICT[clean];
    if (hit) return raw.replace(trimmed, hit[idx]);
    // Teilmuster wie "Touren-Sammlung (3)" oder "Abzeichen (2 / 8)"
    const m1 = /^(Freunde|Abzeichen|Logbuch|Erfolge|Unterwegs|Gemerkt)\s*(\([^)]+\))$/.exec(clean);
    if (m1 && DICT[m1[1]]) return raw.replace(trimmed, `${DICT[m1[1]][idx]} ${m1[2]}`);
    return raw;
  };

  function translateNode(node) {
    if (node.nodeType === 3) {
      // Hat die App den Text seither selbst geändert, gilt der neue Text als Vorlage
      const o = origText.get(node), base = o && o.shown === node.nodeValue ? o.base : node.nodeValue;
      const next = cur === 'de' ? base : I.t(base, cur);
      origText.set(node, { base, shown: next });
      if (node.nodeValue !== next) node.nodeValue = next;
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') return;
    if (node.hasAttribute('placeholder')) {
      const m = origAttr.get(node) || {};
      if (m.placeholder == null) { m.placeholder = node.getAttribute('placeholder'); origAttr.set(node, m); }
      const next = cur === 'de' ? m.placeholder : I.t(m.placeholder, cur);
      if (node.getAttribute('placeholder') !== next) node.setAttribute('placeholder', next);
    }
    for (let c = node.firstChild; c; c = c.nextSibling) translateNode(c);
  }

  let busy = false;
  I.apply = (root = document.body) => {
    if (!root || busy) return;
    busy = true;
    try { translateNode(root); } finally { busy = false; }
  };

  I.set = (lang) => {
    if (!I.LANGS.some((l) => l.id === lang)) return;
    cur = lang;
    AP.store.set(KEY, lang);
    document.documentElement.lang = lang === 'de' ? 'de-CH' : lang;
    I.apply(document.body);
    AP.emit('lang', lang);
    const info = I.LANGS.find((l) => l.id === lang);
    AP.toast?.(`${I.t('Sprache')}: ${info?.name || lang}`);
  };

  // Ehrlich sagen, dass erst die Bedienung übersetzt ist
  const NOTE = { fr: 'Pour l’instant, seuls les boutons et titres principaux sont traduits. Les avertissements et les textes des randonnées sont en allemand.', it: 'Per ora sono tradotti solo i pulsanti e i titoli principali. Gli avvisi e i testi delle gite sono in tedesco.', en: 'Only the main buttons and headings are translated so far. Warnings and tour texts are in German.' };
  I.pickerHtml = () => `<div class="lang-box"><div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><b>${I.t('Sprache')}</b><small class="muted">${I.LANGS.find((l) => l.id === cur)?.name || ''}</small></div><div class="lang-grid">${I.LANGS.map((l) => `<button type="button" class="lang-btn ${cur === l.id ? 'on' : ''}" data-setlang="${l.id}"><b>${l.code}</b><small>${l.name.replace(' (CH)', '')}</small></button>`).join('')}</div>${NOTE[cur] ? `<p class="muted" style="margin:8px 0 0;font-size:12.5px">${NOTE[cur]}</p>` : ''}</div>`;

  I.bindPicker = (el, cb) => {
    AP.$$('[data-setlang]', el).forEach((b) => (b.onclick = () => {
      AP.haptic?.(5);
      I.set(b.dataset.setlang);
      cb?.();
    }));
  };

  // Automatisch bei DOM-Änderungen anwenden, sobald eine Fremdsprache gewählt ist
  let obsT = 0;
  const startObserver = () => {
    if (cur !== 'de') I.apply(document.body);
    const mo = new MutationObserver(() => {
      if (cur === 'de' || busy) return;
      clearTimeout(obsT);
      obsT = setTimeout(() => I.apply(document.body), 25);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();
})();
