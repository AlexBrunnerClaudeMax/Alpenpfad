/* Läuft als Erstes: Ist eine andere Sprache gewählt, bleibt der deutsche Text der Startseite kurz unsichtbar (js/lang.js zeigt ihn übersetzt) */
try {
  if (/^"(fr|it|en)"$/.test(localStorage.getItem('ap2_lang') || '')) {
    document.documentElement.classList.add('lang-wait');
    setTimeout(function () { document.documentElement.classList.remove('lang-wait'); }, 3000);
  }
} catch (e) { /* ohne Speicher bleibt es Deutsch */ }
