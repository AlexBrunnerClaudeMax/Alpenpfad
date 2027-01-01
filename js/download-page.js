// download.html: Installieren-Knopf (ausgelagert, damit die CSP script-src 'self' gilt)
(function () {
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('./sw.js').catch(function () {});
  var deferred = null, btn = document.getElementById('installBtn'), hint = document.getElementById('hint');
  var ua = navigator.userAgent || '';
  var ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    document.documentElement.classList.add('ios');
    var h = document.getElementById('iosHint');
    if (h && (!/Safari/i.test(ua) || /CriOS|FxiOS|EdgiOS/i.test(ua))) h.textContent = 'Du bist nicht in Safari. Tippe auf «All in Alps öffnen» oder öffne diese Seite in Safari, dort gibt es «Zum Home-Bildschirm» sicher (bei Chrome auf dem iPhone: Teilen-Symbol oben rechts, dann «Zum Home-Bildschirm»).';
    if (h && window.navigator.standalone) h.textContent = 'All in Alps ist schon auf deinem Home-Bildschirm.';
  }
  var show = function (t) { hint.textContent = t; hint.classList.remove('hidden'); };
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; btn.textContent = 'App jetzt installieren (1 Klick)'; });
  window.addEventListener('appinstalled', function () { deferred = null; btn.textContent = 'Installiert'; show('All in Alps ist jetzt auf deinem Gerät. Du findest das Symbol bei deinen Apps.'); });
  if (window.matchMedia && matchMedia('(display-mode: standalone)').matches) btn.textContent = 'Schon installiert';
  // Vom QR-Code (?apk=1): auf Android startet der Download von selbst
  // Liegt im Browser noch eine alte Fassung dieser Seite, zählt trotzdem die neuste Nummer
  var apk = document.getElementById('apkBtn'), newest = fetch('./version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) { if (apk && /^\d+\.\d+\.\d+$/.test(d.v) && /^https:\/\/alexbrunnerclaudemax\.github\.io\//.test(d.apk)) { apk.href = d.apk; apk.textContent = 'Android-App ' + d.v + ' herunterladen (APK)'; } }).catch(function () {});
  if (/[?&]apk=1/.test(location.search) && /Android/i.test(ua) && apk) setTimeout(function () { newest.then(function () { show('Der Download läuft. Danach die Datei antippen und «Installieren» wählen.'); location.href = apk.href; }); }, 600);
  btn.addEventListener('click', function () {
    if (deferred) { deferred.prompt(); deferred.userChoice.catch(function () {}).then(function () { deferred = null; }); return; }
    if (ios) return show('iPhone und iPad: In Safari unten auf «Teilen» tippen, dann «Zum Home-Bildschirm».');
    if (/Android/i.test(ua)) return show('Android: In Chrome oben rechts auf das Menü (drei Punkte) tippen, dann «App installieren».');
    show('Computer: In Chrome oder Edge rechts in der Adresszeile auf das Installieren-Symbol klicken.');
  });
})();
