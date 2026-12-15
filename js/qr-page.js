// Online-QR-Code.html: QR-Code zur Online-Adresse (ausgelagert für CSP)
(function () {
  var url = document.getElementById('url').href, box = document.getElementById('qr');
  try { var q = qrcode(0, 'M'); q.addData(url); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); }
  catch (e) { box.textContent = 'QR-Code nicht verfügbar. Bitte die Adresse unten abtippen.'; box.style.color = '#0D1914'; }
})();
