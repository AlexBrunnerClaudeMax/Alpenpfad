// handy.html: WLAN-Link und QR-Code für das Handy (ausgelagert für CSP)
(async function () {
  const linkEl = document.getElementById('mobileUrlLink');
  const qrBox = document.getElementById('qrBox');
  const copyBtn = document.getElementById('copyUrlBtn');

  // Nur echte http(s)-Adressen anzeigen und verlinken
  const safe = (u) => { try { const x = new URL(String(u), location.href); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; } };
  let targetUrl = safe(window.location.origin + '/index.html');
  let lanOff = false;
  try {
    const res = await fetch('./api/lan-info');
    if (res.ok) {
      const info = await res.json();
      if (info && info.lan === false) lanOff = true;
      if (info && info.mobileUrl && safe(info.mobileUrl)) targetUrl = safe(info.mobileUrl);
    }
  } catch (e) {}

  linkEl.textContent = targetUrl;
  if (targetUrl) linkEl.href = targetUrl; else linkEl.removeAttribute('href');

  qrBox.textContent = '';
  if (lanOff) {
    const d = document.createElement('div');
    d.style.cssText = 'color:#111827;font-size:13px;padding:10px;';
    d.textContent = 'Der Server läuft nur für diesen PC. Für das Handy bitte «Handy-App-Starten.bat» verwenden (Heim-WLAN).';
    qrBox.appendChild(d);
  } else if (typeof window.qrcode === 'function' && targetUrl) {
    const qr = window.qrcode(0, 'M');
    qr.addData(targetUrl);
    qr.make();
    qrBox.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true });
  } else {
    const d = document.createElement('div');
    d.style.cssText = 'color:#111827;font-size:13px;padding:10px;';
    d.appendChild(document.createTextNode('Bitte Adresse unten direkt am Handy eingeben:'));
    d.appendChild(document.createElement('br'));
    const s = document.createElement('strong');
    s.style.wordBreak = 'break-all';
    s.textContent = targetUrl;
    d.appendChild(s);
    qrBox.appendChild(d);
  }

  copyBtn.addEventListener('click', () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(targetUrl);
      copyBtn.textContent = 'Link kopiert!';
      setTimeout(() => { copyBtn.textContent = 'WLAN-Link kopieren'; }, 2000);
    }
  });
})();
