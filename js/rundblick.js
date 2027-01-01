/* Rundblick als echtes 3D-Bild: das Gelände rund um den Standort, mit Luftbildern von swisstopo darauf.
   Gerechnet wird ein Netz aus Strahlen, die vom Auge bis 80 km weit gehen. Was hinter einem Berg liegt, fällt weg.
   Die gleiche Rechnung liefert die Umrisse der Berge für das Kamerabild und den genauen Ort jedes Gipfels. */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.rund = {});
  const RAD = Math.PI / 180, DEG = 180 / Math.PI, FAR = 80000;
  const pause = () => new Promise((r) => setTimeout(r));

  /* Höhen: nah sehr fein (rund 7 m), dann 13 m, 26 m, 52 m und ganz weit weg das Grundrelief (210 m). Zurück: h(lon, lat, Entfernung) */
  P.ground = async (ll, fine) => {
    const D = AP.dem, base = D.reader(await D.base()); if (!fine) { const h = (lon, lat) => base(lon, lat); h.miss = 0; return h; }
    const A = (r, z) => D.area(D.bbox([ll], r), z).catch(() => null), [a, b, m, c] = await Promise.all([A(1500, 13), A(6000, 12), A(16000, 11), A(30000, 10)]), L = [[1450, a], [5900, b], [15700, m], [29500, c]].filter((x) => x[1]);
    const h = (lon, lat, q) => { for (const [r, f] of L) if (q < r) { const v = f(lon, lat); if (Number.isFinite(v)) return v; } return base(lon, lat); };
    h.miss = [a, b, m, c].reduce((s, x) => s + (x ? x.miss : 9), 0); return h;
  };
  // Steigung des Blicks zu einem Punkt: Höhe über dem Auge geteilt durch Entfernung, Erdkrümmung abgezogen
  const slope = (h, eye, q) => (h - eye - AP.dem.drop(q)) / q;

  /* Wo steht ein Gipfel genau? p = { ll, ele }. Gesucht wird der höchste Punkt des Geländes rund um die Koordinate,
     damit der Name auf der gezeichneten Spitze sitzt. Dazu, ob ein anderer Berg davor steht */
  P.spot = (ll, eye, h, p) => {
    const d0 = AP.dist(ll, p.ll), kx = 111320 * Math.cos(ll[1] * RAD), r = d0 > 24000 ? 260 : d0 > 5900 ? 130 : 60; let top = -1e9, at = p.ll;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const q = [p.ll[0] + (i * r) / 3 / kx, p.ll[1] + (j * r) / 3 / 111320], v = h(q[0], q[1], d0); if (v > top) { top = v; at = q; } }
    if (!(top > -1e8)) return null;
    const d = AP.dist(ll, at), t = slope(top, eye, d), brg = (Math.atan2((at[0] - ll[0]) * Math.cos(((at[1] + ll[1]) / 2) * RAD), at[1] - ll[1]) * DEG + 360) % 360; let m = -1e9;
    for (let q = 20; q < d - Math.max(r * 1.2, d * 0.012); q += Math.max(10, q * 0.008)) { const u = q / d, v = h(ll[0] + (at[0] - ll[0]) * u, ll[1] + (at[1] - ll[1]) * u, q); if (v === v) { const s = slope(v, eye, q); if (s > m) m = s; } }
    return { ang: Math.atan(t) * DEG, brg, sees: t >= m - 0.0004, clear: (t - m) * DEG };
  };

  // Ort oder See: sieht man die Stelle vom Auge aus? up = Meter über dem Boden. Zurück wie bei spot
  P.point = (ll, eye, h, p, up = 4) => {
    const d = AP.dist(ll, p.ll), v0 = h(p.ll[0], p.ll[1], d); if (v0 !== v0) return null; const t = slope(v0 + up, eye, d); let m = -1e9;
    for (let q = 20; q < d * 0.985 - 20; q += Math.max(12, q * 0.01)) { const u = q / d, v = h(ll[0] + (p.ll[0] - ll[0]) * u, ll[1] + (p.ll[1] - ll[1]) * u, q); if (v === v) { const s = slope(v, eye, q); if (s > m) { m = s; if (m > t + 0.0008) return null; } } }
    return { ang: Math.atan(t) * DEG, brg: (Math.atan2((p.ll[0] - ll[0]) * Math.cos(((p.ll[1] + ll[1]) / 2) * RAD), p.ll[1] - ll[1]) * DEG + 360) % 360, d };
  };
  // Welcher Punkt im Gelände liegt in dieser Richtung? null = Himmel
  P.hit = (ll, eye, h, az, ang) => {
    const a = az * RAD, sx = Math.sin(a) / (111320 * Math.cos(ll[1] * RAD)), sy = Math.cos(a) / 111320, t = Math.tan(ang * RAD);
    for (let q = 30; q < FAR; q += Math.max(6, q * 0.004)) { const p = [ll[0] + sx * q, ll[1] + sy * q], v = h(p[0], p[1], q); if (v === v && slope(v, eye, q) >= t) return { ll: p, d: q }; } return null;
  };
  /* Beim Heranzoomen: feine Höhen rund um den Ort im Blick. Zurück: h wie bei ground */
  P.closer = async (to, d, h) => {
    const r = Math.max(2500, Math.min(9000, d * 0.3)), z = d > 30000 ? 11 : d > 9000 ? 12 : 13, f = await AP.dem.area(AP.dem.bbox([to], z === 13 ? Math.min(r, 3200) : r), z), w = AP.dem.bbox([to], (z === 13 ? Math.min(r, 3200) : r) * 0.97);
    return (lon, lat, q) => { if (lon > w[0] && lon < w[2] && lat > w[1] && lat < w[3]) { const v = f(lon, lat); if (v === v) return v; } return h(lon, lat, q); };
  };

  /* Netz rechnen. nA = Anzahl Strahlen. from, to = nur diese Strahlen (Ausschnitt beim Heranzoomen). Zurück:
     V (x Ost, y Nord, z oben, Normale, Ortsraster, Schnee), I (Dreiecke), hz (Horizont je Strahl in Grad), ridge (Umrisse: Strahl, Winkel links, rechts, Entfernung) */
  P.mesh = async (ll, eye, h, nA, { alive = () => true, snow = null, step = 0.0068, from = 0, to = nA } = {}) => {
    const D = AP.dem, kx = 111320 * Math.cos(ll[1] * RAD), ds = []; for (let q = 0.8; q < FAR; q += Math.max(q < 30 ? 1.5 : 3, q * step)) ds.push(q);
    const n = ds.length, hz = new Float32Array(nA), dr = ds.map(D.drop); let V = new Float32Array(1 << 18), I = new Uint32Array(1 << 18), nv = 0, ni = 0; const ridge = [];
    const X0 = D.mx(ll[0], 0), Y0 = D.my(ll[1], 0), W = 10, grow = (A, need) => { if (need <= A.length) return A; const B = new A.constructor(Math.max(A.length * 2, need)); B.set(A); return B; };
    const col = () => ({ z: new Float32Array(n), see: new Uint8Array(n), id: new Int32Array(n).fill(-1), edges: [] }); let prev = null, cur = col(), first = null, t0 = performance.now();
    const ray = (c, o) => {
      const a = (c / nA) * 2 * Math.PI, sa = Math.sin(a), ca = Math.cos(a), sx = sa / kx, sy = ca / 111320; let m = -1e9, last = 0; o.edges.length = 0; o.id.fill(-1);
      for (let k = 0; k < n; k++) {
        const q = ds[k], v = h(ll[0] + sx * q, ll[1] + sy * q, q), z = v === v ? v : NaN; o.z[k] = z; if (z !== z) { o.see[k] = 0; continue; }
        const t = (z - eye - dr[k]) / q; o.see[k] = t >= m - 0.0006 ? 1 : 0;
        if (t > m) { if (last && q - last > Math.max(90, last * 0.045)) o.edges.push([Math.atan(m) * DEG, last]); m = t; last = q; }
      }
      o.edges.push([Math.atan(m) * DEG, last]); return Math.atan(m) * DEG;
    };
    const vert = (o, other, c, k) => {
      if (o.id[k] >= 0) return o.id[k]; const a = (c / nA) * 2 * Math.PI, sa = Math.sin(a), ca = Math.cos(a), q = ds[k], z = o.z[k], i = nv * W; V = grow(V, i + W);
      const kb = k < n - 1 && o.z[k + 1] === o.z[k + 1] ? k + 1 : k, ka = k && o.z[k - 1] === o.z[k - 1] ? k - 1 : k, gr = kb > ka ? (o.z[kb] - o.z[ka]) / (ds[kb] - ds[ka]) : 0, zo = other.z[k], gt = zo === zo ? ((zo - z) * (other.c > o.c ? 1 : -1)) / (q * ((2 * Math.PI) / nA)) : 0;
      const nx = -(gr * sa + gt * ca), ny = -(gr * ca - gt * sa), l = 1 / Math.hypot(nx, ny, 1), lon = ll[0] + (sa / kx) * q, lat = ll[1] + (ca / 111320) * q;
      V[i] = sa * q; V[i + 1] = ca * q; V[i + 2] = z - eye - dr[k]; V[i + 3] = nx * l; V[i + 4] = ny * l; V[i + 5] = l; V[i + 6] = (D.mx(lon, 0) - X0) * 4096; V[i + 7] = (D.my(lat, 0) - Y0) * 4096; V[i + 8] = z; V[i + 9] = snow ? snow(lon, lat, z) : 0;
      return (o.id[k] = nv++);
    };
    for (let c = from; c <= to; c++) {
      if (c < nA || from) { cur.c = c; hz[((c % nA) + nA) % nA] = ray(c, cur); } else { cur = { ...first, id: new Int32Array(n).fill(-1), c: nA }; }
      if (prev) {
        for (let k = 0; k < n - 1; k++) {
          if (!(prev.see[k] | prev.see[k + 1] | cur.see[k] | cur.see[k + 1])) continue; if (prev.z[k] !== prev.z[k] || prev.z[k + 1] !== prev.z[k + 1] || cur.z[k] !== cur.z[k] || cur.z[k + 1] !== cur.z[k + 1]) continue;
          const a = vert(prev, cur, c - 1, k), b = vert(prev, cur, c - 1, k + 1), d = vert(cur, prev, c, k), e = vert(cur, prev, c, k + 1); I = grow(I, ni + 6);
          I[ni++] = a; I[ni++] = b; I[ni++] = e; I[ni++] = a; I[ni++] = e; I[ni++] = d;
        }
        // Umrisse verbinden: gleicher Grat in zwei Strahlen nebeneinander
        for (const [a, q] of prev.edges) { let best = null, bd = 0.9 * (360 / nA) + 0.16; for (const [b, r] of cur.edges) { const w = Math.abs(a - b); if (w < bd && Math.abs(q - r) < Math.max(120, q * 0.14)) { bd = w; best = [b, r]; } } if (best) ridge.push([c - 1, a, best[0], q]); }
      }
      if (c === 0 && !from) first = { z: cur.z.slice(), see: cur.see.slice(), edges: cur.edges.map((e) => e.slice()) };
      const old = prev; prev = cur; cur = old && old.z ? old : col();
      if (performance.now() - t0 > 24) { await pause(); if (!alive()) return null; t0 = performance.now(); }
    }
    return { V: V.subarray(0, nv * W), I: I.subarray(0, ni), nv, hz, nA, ridge, ll, eye };
  };

  /* Kamera: Richtung, Neigung, Drehung (Grad), f = Brennweite in Pixeln, cy = Zeile der Bildmitte.
     Zurück: Blick-Achsen und eine Funktion, die Himmelsrichtung und Winkel in Pixel umrechnet */
  P.cam = (yaw, pitch, roll, f, w, h, cy = h / 2) => {
    const a = yaw * RAD, b = pitch * RAD, c = roll * RAD, F = [Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)], R0 = [Math.cos(a), -Math.sin(a), 0], U0 = [-Math.sin(a) * Math.sin(b), -Math.cos(a) * Math.sin(b), Math.cos(b)];
    const R = R0.map((v, i) => v * Math.cos(c) + U0[i] * Math.sin(c)), U = U0.map((v, i) => v * Math.cos(c) - R0[i] * Math.sin(c));
    const at = (az, ang) => { const q = az * RAD, e = ang * RAD, d = [Math.sin(q) * Math.cos(e), Math.cos(q) * Math.cos(e), Math.sin(e)], z = d[0] * F[0] + d[1] * F[1] + d[2] * F[2]; if (z < 0.05) return null; return [w / 2 + (f * (d[0] * R[0] + d[1] * R[1] + d[2] * R[2])) / z, cy - (f * (d[0] * U[0] + d[1] * U[1] + d[2] * U[2])) / z]; };
    const back = (x, y) => { const u = (x - w / 2) / f, v = (cy - y) / f, d = F.map((q, i) => q + R[i] * u + U[i] * v), l = Math.hypot(...d); return [(Math.atan2(d[0], d[1]) * DEG + 360) % 360, Math.asin(d[2] / l) * DEG]; };
    return { F, R, U, f, w, h, cy, at, back };
  };

  // ---------- Zeichnen ----------
  const VS = `#version 300 es
  in vec3 p; in vec3 n; in vec2 m; in vec2 e; uniform mat4 M; out vec3 vN; out vec2 vM; out vec2 vE; out vec3 vP; void main(){ gl_Position = M * vec4(p, 1.); vN = n; vM = m; vE = e; vP = p; }`;
  const FS = `#version 300 es
  precision highp float; in vec3 vN; in vec2 vM; in vec2 vE; in vec3 vP; out vec4 o;
  uniform sampler2D T0, T1, T2, T3, T4, T5; uniform vec4 B[6]; uniform vec3 S; uniform vec3 C; uniform vec3 H; uniform float on[6];
  float rnd(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(rnd(i), rnd(i + vec2(1., 0.)), f.x), mix(rnd(i + vec2(0., 1.)), rnd(i + 1.), f.x), f.y); }
  vec4 pick(sampler2D t, vec4 b, float k){ vec2 u = (vM - b.xy) * b.z; vec2 a = smoothstep(vec2(0.), vec2(.04), u) * smoothstep(vec2(0.), vec2(.04), 1. - u); vec4 c = texture(t, u); return vec4(c.rgb, c.a * a.x * a.y * k); }
  void main(){
    vec3 N = normalize(vN); float d = length(vP), h = vE.x, st = length(N.xy) / max(N.z, .05);
    vec3 col = mix(mix(vec3(.33,.45,.28), vec3(.50,.52,.38), clamp((h - 1500.) / 700., 0., 1.)), vec3(.56,.55,.53), clamp(max((h - 2300.) / 600., (st - .9) / .7), 0., 1.));
    vec4 a; a = pick(T4, B[4], on[4]); col = mix(col, a.rgb, a.a); a = pick(T3, B[3], on[3]); col = mix(col, a.rgb, a.a); a = pick(T2, B[2], on[2]); col = mix(col, a.rgb, a.a); a = pick(T1, B[1], on[1]); col = mix(col, a.rgb, a.a); a = pick(T0, B[0], on[0]); col = mix(col, a.rgb, a.a); a = pick(T5, B[5], on[5]); col = mix(col, a.rgb, a.a);
    // Ganz nah reicht das Luftbild nicht: feine Körnung wie Gras und Geröll, nach 160 m ist sie weg
    float nr = 1. - smoothstep(30., 160., d); if (nr > 0.) { float g1 = ns(vP.xy * 1.3), g2 = ns(vP.xy * 5.1), g3 = ns(vP.xy * 17.); float g = g1 * .45 + g2 * .33 + g3 * .22 * (1. - smoothstep(6., 30., d)); col *= 1. + (g - .5) * .5 * nr; N = normalize(N + vec3(g2 - .5, g1 - .5, 0.) * .35 * nr); }
    float sn = smoothstep(3., 22., vE.y) * (1. - smoothstep(1.1, 2.1, st) * .75); col = mix(col, vec3(.93, .95, .985), sn);
    float l = max(dot(N, S), 0.); col *= mix(vec3(.74, .82, .96), C, smoothstep(-.05, .75, l)) * (.80 + .30 * l);
    col = pow(clamp(col, 0., 1.), vec3(.94));
    float f = 1. - exp(-pow(d / 52000., 1.15)); col = mix(col, H, clamp(f, 0., .9)); o = vec4(col, 1.);
  }`;
  const VQ = `#version 300 es
  in vec2 p; out vec2 q; void main(){ q = p; gl_Position = vec4(p, .9999, 1.); }`;
  const FQ = `#version 300 es
  precision highp float; in vec2 q; out vec4 o; uniform vec3 F, R, U; uniform vec2 K; uniform float Y; uniform vec3 S; uniform vec3 H;
  void main(){ vec3 d = normalize(F + R * q.x * K.x + U * (q.y - Y) * K.y); float e = clamp(d.z, 0., 1.), s = max(dot(d, S), 0.);
    vec3 c = mix(H, vec3(.36, .60, .87), pow(e, .42)); c = mix(c, vec3(.13, .33, .66), smoothstep(.25, 1., e)); c += vec3(1., .78, .45) * (pow(s, 24.) * .22 + pow(s, 400.) * .5 + smoothstep(.99990, .99996, s)); if (d.z < 0.) c = mix(H * .96, vec3(.44, .45, .40), smoothstep(0., .25, -d.z)); o = vec4(min(c, 1.), 1.); }`;

  P.Scene = class {
    constructor(cv, big) {
      const g = (this.g = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })); if (!g) throw new Error('kein WebGL 2');
      this.cv = cv; this.big = big; const mk = (v, f) => { const p = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(x)); g.attachShader(p, x); } g.linkProgram(p); return p; };
      this.p = mk(VS, FS); this.q = mk(VQ, FQ); const U = (p, L) => Object.fromEntries(L.map((k) => [k, g.getUniformLocation(p, k)]));
      this.up = U(this.p, ['M', 'S', 'C', 'H', 'B', 'on', 'T0', 'T1', 'T2', 'T3', 'T4', 'T5']); this.uq = U(this.q, ['F', 'R', 'U', 'K', 'Y', 'S', 'H']);
      this.slot = [0, 1].map(() => ({ va: g.createVertexArray(), vb: g.createBuffer(), ib: g.createBuffer(), n: 0 }));
      this.qa = g.createVertexArray(); g.bindVertexArray(this.qa); const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); const l = g.getAttribLocation(this.q, 'p'); g.enableVertexAttribArray(l); g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0);
      this.tex = []; this.box = new Float32Array(24); this.on = new Float32Array(6); this.sun = [0.4, -0.5, 0.75]; this.dead = false;
    }
    // Platz 0 = ganzer Rundblick, Platz 1 = feiner Ausschnitt beim Heranzoomen (z = { az, half } in Grad)
    setMesh(m, z) {
      const g = this.g, s = this.slot[z ? 1 : 0]; if (z) this.near = z; else { this.m = m; this.near = null; } g.bindVertexArray(s.va); g.bindBuffer(g.ARRAY_BUFFER, s.vb); g.bufferData(g.ARRAY_BUFFER, m.V, g.STATIC_DRAW);
      for (const [k, n, o] of [['p', 3, 0], ['n', 3, 12], ['m', 2, 24], ['e', 2, 32]]) { const l = g.getAttribLocation(this.p, k); g.enableVertexAttribArray(l); g.vertexAttribPointer(l, n, g.FLOAT, false, 40, o); }
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, s.ib); g.bufferData(g.ELEMENT_ARRAY_BUFFER, m.I, g.STATIC_DRAW); s.n = m.I.length;
    }
    // Licht: wo die Sonne steht (Grad). Tief stehend ist es wärmer
    light(az, alt) { const a = Math.max(6, alt) * RAD; this.sun = [Math.sin(az * RAD) * Math.cos(a), Math.cos(az * RAD) * Math.cos(a), Math.sin(a)]; const w = Math.max(0, Math.min(1, (alt - 4) / 22)); this.c = [1.16, 0.98 + 0.13 * w, 0.78 + 0.27 * w]; this.h = [0.80 + 0.02 * w, 0.84 + 0.03 * w, 0.87 + 0.05 * w]; }
    /* Luftbilder: fünf Stufen, innen fein, aussen grob. Geladen wird nur, was vom Auge aus wirklich zu sehen ist, das im Blick zuerst */
    async photos(yaw, alive, tick) {
      const g = this.g, m = this.m, D = AP.dem, N = this.big ? 8 : 6, Z = this.big ? [19, 17, 15, 13, 11] : [18, 16, 14, 12, 10], jobs = []; this.free();
      const X = D.mx(m.ll[0], 0), Y = D.my(m.ll[1], 0);
      Z.forEach((z, L) => {
        const s = 2 ** z, tx = Math.round(X * s) - N / 2, ty = Math.round(Y * s) - N / 2, need = new Map(); this.tex[L] = this.texture(L, N);
        this.box.set([(tx / s - X) * 4096, (ty / s - Y) * 4096, s / 4096 / N, 0], L * 4); this.on[L] = 0;
        const inner = L ? (N / 2 - 1) / 2 ** Z[L - 1] : 0;
        for (let i = 0; i < m.nv; i++) { const dx = m.V[i * 10 + 6] / 4096, dy = m.V[i * 10 + 7] / 4096; if (Math.abs(dx) < inner && Math.abs(dy) < inner) continue; const a = Math.floor((X + dx) * s) - tx, b = Math.floor((Y + dy) * s) - ty; if (a < 0 || b < 0 || a >= N || b >= N) continue; const k = b * N + a, v = need.get(k); if (v) v.n++; else need.set(k, { a, b, n: 1, az: Math.atan2(dx, -dy) * DEG }); }
        for (const v of need.values()) if (v.n > 2) jobs.push({ ...v, L, z, x: tx + v.a, y: ty + v.b, o: [70, 50, 25, 0, 20][L] });
      });
      // Zuerst, was gerade im Blick ist. Dreht man sich, wird dort weitergeladen
      const r = await this.fill(jobs, next, alive, tick); return r;
      function next() { const y = yaw(); let b = 0, bv = 1e9; for (let i = 0; i < jobs.length; i++) { const v = Math.abs(((jobs[i].az - y + 540) % 360) - 180) + jobs[i].o; if (v < bv) { bv = v; b = i; } } return jobs.splice(b, 1)[0]; }
    }
    async fill(q, next, alive, tick) {
      const g = this.g, n = q.length; let dirty = new Set(), bad = 0; const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d', { willReadFrequently: true });
      const one = async (j) => {
        try {
          const r = await fetch(`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${j.z}/${j.x}/${j.y}.jpeg`, { mode: 'cors' }); if (!r.ok) throw 0; const bmp = await createImageBitmap(await r.blob()); if (!alive() || this.dead) return;
          cx.drawImage(bmp, 0, 0, 256, 256); bmp.close?.(); const im = cx.getImageData(0, 0, 256, 256), A = im.data; let w = 0; for (let i = 0; i < A.length; i += 4) if (A[i] > 250 && A[i + 1] > 250 && A[i + 2] > 250) w++;
          // Ausserhalb der Schweiz ist das Luftbild weiss: dort bleibt die gerechnete Farbe
          if (w > 3000) for (let i = 0; i < A.length; i += 4) if (A[i] > 246 && A[i + 1] > 246 && A[i + 2] > 246) A[i + 3] = 0;
          g.activeTexture(g.TEXTURE0 + j.L); g.bindTexture(g.TEXTURE_2D, j.t || this.tex[j.L]); g.texSubImage2D(g.TEXTURE_2D, 0, j.a * 256, j.b * 256, 256, 256, g.RGBA, g.UNSIGNED_BYTE, im.data); if (!j.t) this.on[j.L] = 1; dirty.add(j.L);
        } catch { bad++; }
      };
      const flush = () => { if (this.dead || !alive()) return; for (const L of dirty) { if (!this.tex[L]) continue; g.activeTexture(g.TEXTURE0 + L); g.bindTexture(g.TEXTURE_2D, this.tex[L]); g.generateMipmap(g.TEXTURE_2D); } if (dirty.size) { dirty = new Set(); tick(); } };
      const iv = setInterval(flush, 300); await Promise.all([...Array(8)].map(async () => { while (q.length && alive() && !this.dead) await one(next()); })); clearInterval(iv); flush(); return { n, bad };
    }
    texture(L, N) {
      const g = this.g, t = g.createTexture(); g.activeTexture(g.TEXTURE0 + L); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, Math.floor(Math.log2(N * 256)) + 1, g.RGBA8, N * 256, N * 256);
      for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
      const an = g.getExtension('EXT_texture_filter_anisotropic'); if (an) g.texParameterf(g.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t;
    }
    /* Herangezoomt: ein scharfes Luftbild genau dort, wohin man schaut. to = Ort, mpp = Meter pro Bildpunkt, m = feines Netz.
       Das bisherige scharfe Bild bleibt, bis das neue ganz da ist */
    async close_up(to, mpp, m, alive, tick) {
      const g = this.g, D = AP.dem, N = this.big ? 8 : 6, z = Math.max(12, Math.min(18, Math.round(Math.log2((156543 * Math.cos(to[1] * RAD)) / mpp)))), s = 2 ** z, X = D.mx(m.ll[0], 0), Y = D.my(m.ll[1], 0), tx = Math.round(D.mx(to[0], 0) * s) - N / 2, ty = Math.round(D.my(to[1], 0) * s) - N / 2, need = new Set();
      for (let i = 0; i < m.nv; i++) { const a = Math.floor((X + m.V[i * 10 + 6] / 4096) * s) - tx, b = Math.floor((Y + m.V[i * 10 + 7] / 4096) * s) - ty; if (a >= 0 && b >= 0 && a < N && b < N) need.add(b * N + a); }
      const t = this.texture(5, N), jobs = [...need].map((k) => ({ a: k % N, b: Math.floor(k / N), L: 5, z, x: tx + (k % N), y: ty + Math.floor(k / N), t })).sort((p, q) => Math.hypot(p.a - N / 2, p.b - N / 2) - Math.hypot(q.a - N / 2, q.b - N / 2));
      const r = await this.fill(jobs, () => jobs.shift(), alive, () => {}); if (this.dead) return r; if (!alive() || r.bad >= r.n) { g.deleteTexture(t); return r; }
      if (this.tex[5]) g.deleteTexture(this.tex[5]); this.tex[5] = t; g.activeTexture(g.TEXTURE5); g.bindTexture(g.TEXTURE_2D, t); g.generateMipmap(g.TEXTURE_2D); this.box.set([(tx / s - X) * 4096, (ty / s - Y) * 4096, s / 4096 / N, 0], 20); this.on[5] = 1; tick(); return r;
    }
    draw(c, r) {
      const g = this.g, W = Math.round(c.w * r), H = Math.round(c.h * r); if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; } g.viewport(0, 0, W, H);
      const { F, R, U, f, w, h, cy } = c, oy = 1 - (2 * cy) / h; g.disable(g.DEPTH_TEST); g.useProgram(this.q); g.bindVertexArray(this.qa); g.uniform3fv(this.uq.F, F); g.uniform3fv(this.uq.R, R); g.uniform3fv(this.uq.U, U); g.uniform2f(this.uq.K, w / 2 / f, h / 2 / f); g.uniform1f(this.uq.Y, oy); g.uniform3fv(this.uq.S, this.sky || this.sun); g.uniform3fv(this.uq.H, this.h); g.drawArrays(g.TRIANGLES, 0, 3);
      const nz = this.near, one = this.slot[nz && nz.in(c) ? 1 : 0]; if (!one.n) return; g.enable(g.DEPTH_TEST); g.clear(g.DEPTH_BUFFER_BIT); g.useProgram(this.p); g.bindVertexArray(one.va);
      const nr = 0.8, fr = 120000, ax = (2 * f) / w, ay = (2 * f) / h, zz = (fr + nr) / (fr - nr), zw = (-2 * fr * nr) / (fr - nr), M = new Float32Array(16);
      for (let i = 0; i < 3; i++) { M[i * 4] = R[i] * ax; M[i * 4 + 1] = U[i] * ay + F[i] * oy; M[i * 4 + 2] = F[i] * zz; M[i * 4 + 3] = F[i]; } M[14] = zw;
      g.uniformMatrix4fv(this.up.M, false, M); g.uniform3fv(this.up.S, this.sun); g.uniform3fv(this.up.C, this.c); g.uniform3fv(this.up.H, this.h); g.uniform4fv(this.up.B, this.box); g.uniform1fv(this.up.on, this.on);
      for (let i = 0; i < 6; i++) { g.uniform1i(this.up['T' + i], i); g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, this.tex[i] || null); } g.drawElements(g.TRIANGLES, one.n, g.UNSIGNED_INT, 0);
    }
    free() { this.tex.forEach((t) => this.g.deleteTexture(t)); this.tex = []; this.on.fill(0); }
    close() { if (this.dead) return; this.dead = true; try { this.free(); for (const s of this.slot) { this.g.deleteBuffer(s.vb); this.g.deleteBuffer(s.ib); } this.g.getExtension('WEBGL_lose_context')?.loseContext(); } catch {} }
  };

  // ---------- Kamerabild an den Bergen ausrichten ----------
  /* Himmelsrand im Kamerabild: px = RGBA, w mal h. Für jede Spalte die Zeile, an der der Himmel aufhört.
     Der Rand darf von Spalte zu Spalte nur wenig springen. Zurück: { y: Zeilen, q: wie deutlich der Rand ist (0 bis 1) } */
  P.skyline = (px, w, h) => {
    const G = new Float32Array(w * h), cost = new Float32Array(w * h), from = new Int16Array(w * h), m = 3, C = [0, 1, 2].map((c) => { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = (px[i * 4 + c] * 2 + px[(x ? i - 1 : i) * 4 + c] + px[(x < w - 1 ? i + 1 : i) * 4 + c]) / 4; } return o; });
    // Gesucht ist ein Farbwechsel, egal ob der Berg dunkler ist als der Himmel oder (mit Schnee in der Sonne) heller. Darüber soll es ruhig sein
    for (let x = 0; x < w; x++) { let tex = 0; for (let y = m; y < h - m; y++) { const i = y * w + x; let d = 0, sg = 0, up = 0; for (let c = 0; c < 3; c++) { const A = C[c]; let a = 0; for (let k = 1; k <= m; k++) a += A[i - k * w] - A[i + (k - 1) * w]; a /= m; d += Math.abs(a); sg += a; if (y > m + 2) up += Math.abs(A[i - w] + A[i - 2 * w] - A[i - 3 * w] - A[i - 4 * w < 0 ? i - 3 * w : i - 4 * w]) / 2; } tex += Math.max(0, up / 3 - 4) * 0.12; G[i] = Math.min(60, d / 3 + Math.max(0, sg / 3) * 0.35) - Math.min(40, tex); } }
    for (let y = 0; y < h; y++) cost[y * w] = G[y * w];
    for (let x = 1; x < w; x++) for (let y = 0; y < h; y++) { let b = -1e9, j = y; for (let k = -4; k <= 4; k++) { const q = y + k; if (q < 0 || q >= h) continue; const c = cost[q * w + x - 1] - Math.abs(k) * 2.2; if (c > b) { b = c; j = q; } } cost[y * w + x] = b + (y < m || y >= h - m ? -60 : G[y * w + x]); from[y * w + x] = j; }
    let y = 0, b = -1e18; for (let j = 0; j < h; j++) if (cost[j * w + w - 1] > b) { b = cost[j * w + w - 1]; y = j; }
    const out = new Float32Array(w); let ok = 0; for (let x = w - 1; x >= 0; x--) { out[x] = y; if (G[y * w + x] > 9) ok++; y = from[y * w + x]; }
    return { y: out, q: ok / w, G, w, h };
  };
  /* Wo liegt der gerechnete Horizont im Bild? Er wird in kleinen Schritten über das Bild geschoben (yaw, pitch), gezählt wird,
     wie viel Himmelsrand unter der ganzen Linie liegt. sk = Ergebnis von skyline, c = Kamera in Bildpunkten dieses Bildes,
     pose = [Richtung, Neigung, Drehung]. Zurück: { yaw, pitch } = was man dazuzählen muss, oder null, wenn es nicht eindeutig ist */
  P.fit = (sk, c, yaw, hz, span = 28) => {
    const { G, w, h } = sk, n = hz.length, H = (a) => { const f = ((((a % 360) + 360) % 360) / 360) * n, i = Math.floor(f), u = f - i; return hz[i % n] * (1 - u) + hz[(i + 1) % n] * u; }, half = Math.atan(w / 2 / c.f) * DEG * 1.1, da = (half * 2) / 90, row = c.f * RAD, R = Math.round(9 * row);
    // Rand leicht verwischen, damit ein Bildpunkt daneben noch zählt, und fehlenden Himmel bestrafen
    const B = new Float32Array(w * h); for (let y = 2; y < h - 2; y++) for (let x = 0; x < w; x++) { const i = y * w + x; B[i] = Math.max(-12, Math.min(34, Math.max(G[i], 0.85 * G[i - w], 0.85 * G[i + w], 0.5 * G[i - 2 * w], 0.5 * G[i + 2 * w]))); }
    const run = (dy) => {
      const X = [], Y = []; let lo = 1e9, hi = -1e9; for (let a = -half; a <= half; a += da) { const e = H(yaw + a + dy), q = c.at(yaw + a, e); if (!q || q[0] < 1 || q[0] >= w - 1) continue; X.push(q[0] | 0); Y.push(Math.round(q[1])); if (e < lo) lo = e; if (e > hi) hi = e; }
      let b = { s: -1e9, dy, r: 0, form: hi - lo }; if (X.length < 30) return b;
      for (let r = -R; r <= R; r++) { let s = 0, k = 0; for (let i = 0; i < X.length; i++) { const y = Y[i] + r; if (y > 2 && y < h - 2) { s += B[y * w + X[i]]; k++; } } if (k < X.length * 0.75) continue; s = s / k - Math.abs(r / row) * 0.18 - Math.abs(dy) * 0.03; if (s > b.s) { b.s = s; b.r = r; b.k = k; } } return b;
    };
    const L = []; for (let dy = -span; dy <= span; dy += 0.33) L.push(run(dy)); L.sort((a, b) => b.s - a.s); let b = L[0]; const other = L.find((t) => Math.abs(t.dy - b.dy) > 3) || { s: 0 };
    for (let d = -0.3; d <= 0.3; d += 0.06) { const t = run(b.dy + d); if (t.s > b.s) b = t; }
    let best = 0; for (let x = 0; x < w; x++) best += Math.min(34, Math.max(0, G[Math.round(sk.y[x]) * w + x])); best /= w;
    if (b.s < 7 || b.s < best * 0.55 || b.form < 1.2 || b.s < other.s * 1.16 + 0.4) return null;
    return { yaw: b.dy, pitch: b.r / row, s: b.s, sure: b.s / Math.max(1, other.s) };
  };
})();
