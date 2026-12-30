/* Symbole (Linien-Icons) und farbige Wettersymbole */
(function () {
  'use strict';
  const AP = window.AP;
  const P = {
    compass: '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/>',
    map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    swap: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    sos: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.1 9.9a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    up: '<path d="m3 17 6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
    dl: '<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>',
    down: '<path d="m3 7 6 6 4-4 8 8"/><path d="M14 17h7v-7"/>',
    ruler: '<path d="M21.3 15.3 8.7 2.7a1 1 0 0 0-1.4 0L2.7 7.3a1 1 0 0 0 0 1.4l12.6 12.6a1 1 0 0 0 1.4 0l4.6-4.6a1 1 0 0 0 0-1.4z"/><path d="m7.5 10.5 2 2M10.5 7.5l2 2M13.5 13.5l2 2M16.5 10.5l2 2"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    peak: '<path d="m8 3 4 8 5-5 5 15H2z"/>',
    cable: '<path d="M3 6.5l18-4M12 4.5V9"/><rect x="5" y="9" width="14" height="11" rx="3"/><path d="M5 14.5h14M12 9v5.5"/>',
    boat: '<path d="M2 18c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0"/><path d="M4 14.5 6 8h12l2 6.5"/><path d="M9 8V4h6v4"/>',
    bus: '<rect x="4" y="3" width="16" height="14" rx="2.5"/><path d="M4 10h16M7 17v3M17 17v3"/><circle cx="8" cy="13.8" r=".8"/><circle cx="16" cy="13.8" r=".8"/>',
    car: '<path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11"/><rect x="3" y="11" width="18" height="6" rx="2"/><path d="M6 17v2M18 17v2"/><circle cx="7.5" cy="14" r=".8"/><circle cx="16.5" cy="14" r=".8"/>',
    train: '<rect x="4" y="3" width="16" height="13" rx="3"/><path d="M4 11h16M12 3v8M8 19l-2 3M16 19l2 3"/><circle cx="8" cy="14" r=".5"/><circle cx="16" cy="14" r=".5"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    ticket: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v3M14 11v2M14 15v3"/>',
    next: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    gps: '<path d="M3 11 22 2l-9 19-2-8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    snow: '<path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9"/>',
    alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    backpack: '<path d="M5 10a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M8 21v-5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v5M8 10h8"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    radar: '<path d="M19.07 4.93A10 10 0 0 0 6.99 3.34M4 6h.01M2.29 9.62a10 10 0 1 0 19.02-1.27M16.24 7.76a6 6 0 1 0-8.01 8.91M12 18h.01M17.99 11.66a6 6 0 0 1-2.22 5.01"/><circle cx="12" cy="12" r="2"/><path d="m13.41 10.59 5.66-5.66"/>',
    avalanche: '<path d="m2 20 7-12 4 6 3-4 6 10z"/><path d="M12 4l1 2M15 3l.5 2M18 5l-.5 1.5"/>',
    hut: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    fire: '<path d="M12 22c4 0 7-2.7 7-6.6 0-3.1-1.9-5.4-3.6-7.2-.4 1.9-1.4 3-2.6 3.4.3-3.6-1.3-6.6-4.3-8.6.2 3.2-1.4 5.3-2.9 7.2C4.4 11.8 5 14 5 15.4 5 19.3 8 22 12 22z"/><path d="M12 22c-1.7 0-3-1.2-3-2.9 0-1.8 1.5-2.9 2.3-4.4.8 1.2 1.6 1.8 2.4 2 .6.6 1.3 1.4 1.3 2.4 0 1.7-1.3 2.9-3 2.9z"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    play: '<path d="m6 3 14 9-14 9z"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    wind: '<path d="M17.7 7.7A2.5 2.5 0 1 1 19.5 12H2M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2"/>',
    drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5S12.5 5 12 2.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z"/>',
    thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0z"/>',
    ski: '<path d="m2 21 20-8M9 4.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0M6 14l4-4 3 3 2-5"/>',
    snowshoe: '<ellipse cx="12" cy="12" rx="5" ry="9"/><path d="M8 8h8M8 12h8M8 16h8"/>',
    walk: '<circle cx="13" cy="4" r="2"/><path d="m7 21 3-7 3 3v5M10 14l-1-5 5-1 2 4 3 1M9 9l-3 3"/>',
    home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    spark: '<path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9z"/><path d="M19 3v4M17 5h4M5 17v3M3.5 18.5h3"/>',
    fog: '<path d="M4 14.5A4.5 4.5 0 0 1 6 6.2 6 6 0 0 1 17.4 8 4 4 0 0 1 19 15.2"/><path d="M5 18h11M8 21.5h11"/>',
    cloud: '<path d="M17.5 19H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20.6 12 3.5 3.5 0 0 1 17.5 19z"/>',
    send: '<path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4z"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    watch: '<circle cx="12" cy="12" r="6"/><path d="M12 9v3l2 1M9 2h6l1 4H8zM9 22h6l1-4H8z"/>'
  };
  AP.ic = (name, size) => `<svg class="ic" viewBox="0 0 24 24"${size ? ` style="width:${size}px;height:${size}px"` : ''} aria-hidden="true">${P[name] || P.info}</svg>`;
  AP.hydrateIcons = (root = document) => AP.$$('[data-ic]', root).forEach((el) => { el.outerHTML = AP.ic(el.dataset.ic); });

  // Farbige Wettersymbole nach WMO-Code
  const sunC = '<circle cx="24" cy="24" r="9" fill="#FDB813"/><g stroke="#FDB813" stroke-width="3" stroke-linecap="round"><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M11.3 36.7l3.5-3.5M33.2 14.8l3.5-3.5"/></g>';
  const smallSun = '<circle cx="17" cy="17" r="7" fill="#FDB813"/><g stroke="#FDB813" stroke-width="2.6" stroke-linecap="round"><path d="M17 4v3M4 17h3M7.8 7.8l2.1 2.1M26.2 7.8l-2.1 2.1"/></g>';
  const cloud = (fill = '#fff', stroke = '#9AA5AF') => `<path d="M14 38h22a8 8 0 0 0 0-16 11 11 0 0 0-21-2 9 9 0 0 0-1 18z" fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`;
  const rain = '<g stroke="#2F80ED" stroke-width="3" stroke-linecap="round"><path d="M17 42l-2 4M25 42l-2 4M33 42l-2 4"/></g>';
  const snow = '<g fill="#5AA9E6"><circle cx="16" cy="44" r="2.2"/><circle cx="24" cy="46" r="2.2"/><circle cx="32" cy="44" r="2.2"/></g>';
  const bolt = '<path d="M26 34l-6 9h5l-3 7 9-11h-5l3-5z" fill="#F5A623" stroke="#C77C00" stroke-width="1"/>';
  const fog = '<g stroke="#9AA5AF" stroke-width="3" stroke-linecap="round"><path d="M8 20h32M6 28h36M10 36h28"/></g>';
  AP.wxIcon = (code, cls = 'wxi') => {
    let body;
    const c = Number(code);
    const night = / night/.test(cls);
    const moon = '<path d="M27 8a15 15 0 1 0 15 22A12 12 0 0 1 27 8z" fill="#FCD34D" stroke="#E5B92E" stroke-width="1"/>';
    if (c === 0) body = night ? moon : sunC;
    else if (c === 1 || c === 2) body = (night ? '<g transform="translate(-6,-4) scale(.8)">' + moon + '</g>' : smallSun) + cloud();
    else if (c === 3) body = cloud('#E6EAEE');
    else if (c === 45 || c === 48) body = fog;
    else if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) body = cloud('#DDE3E8') + rain;
    else if ((c >= 71 && c <= 77) || c === 85 || c === 86) body = cloud('#EEF2F6') + snow;
    else if (c >= 95) body = cloud('#C9D0D7', '#6B7680') + bolt;
    else body = cloud();
    return `<svg class="${cls}" viewBox="0 0 48 52" aria-hidden="true">${body}</svg>`;
  };
  AP.wxText = (c, night) => {
    c = Number(c);
    if (night && c <= 1) return c === 0 ? 'Klar' : 'Meist klar';
    if (c === 0) return 'Sonnig';
    if (c === 1) return 'Meist sonnig';
    if (c === 2) return 'Teils bewölkt';
    if (c === 3) return 'Bedeckt';
    if (c === 45 || c === 48) return 'Nebel';
    if (c >= 51 && c <= 57) return 'Nieselregen';
    if (c >= 61 && c <= 67) return 'Regen';
    if (c >= 71 && c <= 77) return 'Schneefall';
    if (c >= 80 && c <= 82) return 'Regenschauer';
    if (c === 85 || c === 86) return 'Schneeschauer';
    if (c >= 95) return 'Gewitter';
    return 'Wechselhaft';
  };
})();
