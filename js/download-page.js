// download.html: Installieren-Knopf (ausgelagert, damit die CSP script-src 'self' gilt)
(function () {
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('./sw.js').catch(function () {});
  var deferred = null, btn = document.getElementById('installBtn'), hint = document.getElementById('hint');
  var ua = navigator.userAgent || '';
  var show = function (t) { hint.textContent = t; hint.classList.remove('hidden'); };
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; btn.textContent = 'App jetzt installieren (1 Klick)'; });
  window.addEventListener('appinstalled', function () { deferred = null; btn.textContent = 'Installiert'; show('AlpenPfad ist jetzt auf deinem Gerät. Du findest das Symbol bei deinen Apps.'); });
  if (window.matchMedia && matchMedia('(display-mode: standalone)').matches) btn.textContent = 'Schon installiert';
  btn.addEventListener('click', function () {
    if (deferred) { deferred.prompt(); deferred.userChoice.catch(function () {}).then(function () { deferred = null; }); return; }
    if (/iPhone|iPad|iPod/i.test(ua)) return show('iPhone und iPad: In Safari unten auf «Teilen» tippen, dann «Zum Home-Bildschirm».');
    if (/Android/i.test(ua)) return show('Android: In Chrome oben rechts auf das Menü (drei Punkte) tippen, dann «App installieren».');
    show('Computer: In Chrome oder Edge rechts in der Adresszeile auf das Installieren-Symbol klicken.');
  });
})();
