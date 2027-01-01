// handy.html: QR-Code zur Online-Adresse. Sie geht von überall und ohne PC, und nur mit https erlaubt das Handy GPS und Offline-Karten.
(function () {
  const URL_APP = 'https://alexbrunnerclaudemax.github.io/Alpenpfad/';
  const linkEl = document.getElementById('mobileUrlLink'), qrBox = document.getElementById('qrBox'), copyBtn = document.getElementById('copyUrlBtn');
  linkEl.textContent = URL_APP; linkEl.href = URL_APP;
  if (typeof window.qrcode === 'function') {
    const qr = window.qrcode(0, 'M'); qr.addData(URL_APP); qr.make();
    qrBox.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true });
  } else {
    qrBox.style.color = '#111827';
    qrBox.textContent = 'Bitte die Adresse unten am Handy eingeben.';
  }
  copyBtn.addEventListener('click', () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(URL_APP);
    copyBtn.textContent = 'Link kopiert!';
    setTimeout(() => { copyBtn.textContent = 'Link kopieren'; }, 2000);
  });
})();
