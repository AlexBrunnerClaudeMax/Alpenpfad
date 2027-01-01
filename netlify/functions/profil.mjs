// Konto, Freunde, geteilte Touren und verschlüsselte Sicherung für «All in Alps». Alles freiwillig.
// Ohne E-Mail und ohne Passwort: Das Gerät erzeugt einen geheimen Kontoschlüssel und behält ihn. Hierher kommt nur ein daraus
// abgeleiteter Zugangswert, gespeichert wird davon nur die Prüfsumme. Die Sicherung ist schon auf dem Gerät verschlüsselt.
// Freunde sind zwei Leute nur, wenn beide einander in der Liste haben. GPS-Spuren kommen nie hierher.
import { getStore } from '@netlify/blobs';

const MAX = { friends: 50, asks: 50, posts: 30, body: 5_000_000, small: 20_000, backup: 4_500_000 };
const LIMIT = { create: 5, ip: 800, createAll: 200, backup: 20 }; // pro Tag
const KINDS = ['hike', 'alpin', 'winterhike', 'snowshoe', 'skitour', 'run', 'bike', 'other'];
const ALLOWED = [/^https:\/\/alexbrunnerclaudemax\.github\.io$/, /^https:\/\/([a-z0-9-]+--)?alpenpfad-schweiz\.netlify\.app$/, /^https?:\/\/localhost(:\d+)?$/, /^capacitor:\/\/localhost$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE = /^ALPS-[A-HJ-NP-Z2-9]{6}$/, HANDLE = /^@[a-z0-9_]{3,20}$/;

const enc = new TextEncoder();
const hash = async (t) => Buffer.from(await crypto.subtle.digest('SHA-256', enc.encode(t))).toString('hex');
const same = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const day = () => new Date().toISOString().slice(0, 10);
const text = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (x, max) => (Number.isFinite(+x) ? Math.min(max, Math.max(0, +x)) : 0);
const newCode = () => 'ALPS-' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ABC[b & 31]).join('');
class Fail extends Error { constructor(status, error, msg) { super(msg); this.status = status; this.error = error; } }

const cors = (req) => {
  const o = req.headers.get('origin') || '', h = { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'Origin' };
  if (o && ALLOWED.some((r) => r.test(o))) h['access-control-allow-origin'] = o;
  return h;
};

export const make = (store) => {
  const get = (k) => store.get(k, { type: 'json' });
  // Lesen, ändern, schreiben. Hat jemand dazwischen geschrieben, nochmals von vorn. fn liefert undefined = nichts ändern
  const upd = async (k, fn, init) => {
    for (let i = 0; i < 8; i++) {
      const r = await store.getWithMetadata(k, { type: 'json' }), cur = r?.data ?? null;
      if (!cur && !init) return null;
      const next = await fn(cur ? structuredClone(cur) : init());
      if (next === undefined) return cur;
      const w = await store.setJSON(k, next, r?.etag ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
      if (w?.modified !== false) return next;
      await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 60 * (i + 1)));
    }
    throw new Fail(503, 'busy', 'Gerade ist viel los. Versuch es nochmals.');
  };
  const count = async (k, max) => { const r = await upd(k, (x) => ({ n: x.n + 1 }), () => ({ n: 0 })); if (r.n > max) throw new Fail(429, 'limit', 'Für heute ist die Grenze erreicht. Morgen geht es weiter.'); };
  const U = (c) => 'u/' + c, uniq = (l) => [...new Set(l)], without = (l, c) => (l || []).filter((x) => x !== c);
  const pub = (u) => ({ code: u.code, name: u.name, handle: u.handle });
  const fresh = (b) => ({ code: '', h: '', name: text(b.name, 40), handle: '', at: Date.now(), fr: [], in: [], out: [], bl: [], posts: [] });
  const login = async (b) => {
    const u = CODE.test(b.code || '') && typeof b.key === 'string' && b.key.length >= 40 && b.key.length <= 100 ? await get(U(b.code)) : null;
    if (!u || !same(u.h, await hash('konto|' + b.key))) throw new Fail(401, 'login', 'Dieses Konto gibt es nicht oder der Schlüssel stimmt nicht.');
    return u;
  };
  const target = (b) => { if (!CODE.test(b.to || '')) throw new Fail(400, 'bad', 'Ungültiger Code'); return b.to; };
  const takeHandle = async (raw, code) => {
    const h = '@' + text(raw, 30).toLowerCase().replace(/^@/, '');
    if (!HANDLE.test(h)) throw new Fail(400, 'handle', 'Der Benutzername braucht 3 bis 20 Zeichen: Buchstaben a bis z, Zahlen und _.');
    const r = await upd('n/' + h, (x) => (x.code && x.code !== code ? undefined : { code }), () => ({ code: '' }));
    if (r?.code !== code) throw new Fail(409, 'handle_taken', 'Dieser Benutzername ist schon vergeben.');
    return h;
  };
  const freeHandle = async (h, code) => { const x = await get('n/' + h); if (x?.code === code) await store.delete('n/' + h); };

  const OPS = {
    async create(b, ip) {
      if (typeof b.key !== 'string' || b.key.length < 40 || b.key.length > 100) throw new Fail(400, 'bad', 'Ungültige Anfrage');
      if (!text(b.name, 40)) throw new Fail(400, 'name', 'Gib bitte einen Namen ein.');
      await count(`l/${day()}/neu-${ip}`, LIMIT.create); await count(`l/${day()}/neu-alle`, LIMIT.createAll);
      const h = await hash('konto|' + b.key);
      let code = '', handle = '';
      for (let i = 0; i < 6 && !code; i++) { const c = newCode(), w = await store.setJSON(U(c), { ...fresh(b), code: c, h }, { onlyIfNew: true }); if (w?.modified !== false) code = c; }
      if (!code) throw new Fail(503, 'busy', 'Das hat nicht geklappt. Versuch es nochmals.');
      try { handle = await takeHandle(b.handle, code); } catch (e) { await store.delete(U(code)); throw e; }
      const u = await upd(U(code), (x) => ({ ...x, handle }));
      await tidy();
      return { me: pub(u) };
    },
    async update(b) {
      const u = await login(b), name = text(b.name, 40);
      if (!name) throw new Fail(400, 'name', 'Gib bitte einen Namen ein.');
      const old = u.handle, handle = b.handle ? await takeHandle(b.handle, u.code) : old;
      const n = await upd(U(u.code), (x) => ({ ...x, name, handle }));
      if (old && old !== handle) await freeHandle(old, u.code);
      return { me: pub(n) };
    },
    // Alles für den Reiter «Freunde» in einer Anfrage
    async sync(b) {
      const u = await login(b), ids = uniq([...u.fr, ...u.in, ...u.out]), all = new Map((await Promise.all(ids.map((c) => get(U(c)).catch(() => null)))).filter(Boolean).map((x) => [x.code, x]));
      const fr = u.fr.map((c) => all.get(c)).filter((x) => x && x.fr.includes(u.code));
      const isFr = new Set([u.code, ...fr.map((x) => x.code)]);
      const card = (x, p) => ({ ...p, likes: undefined, by: x.code, n: (p.likes || []).filter((c) => isFr.has(c) || x.code !== u.code).length, on: (p.likes || []).includes(u.code), ...(x.code === u.code ? { who: (p.likes || []).map((c) => all.get(c)?.name).filter(Boolean) } : {}) });
      const feed = [u, ...fr].flatMap((x) => x.posts.map((p) => card(x, p))).sort((a, c) => c.at - a.at).slice(0, 80);
      const bk = await store.getMetadata('b/' + u.code).catch(() => null);
      return { me: pub(u), friends: fr.map((x) => ({ ...pub(x), posts: x.posts.length })), in: u.in.map((c) => all.get(c)).filter(Boolean).map(pub), out: u.out.map((c) => all.get(c)).filter(Boolean).map(pub), blocked: u.bl.length, feed, backup: bk?.metadata?.at ? { at: bk.metadata.at, size: bk.metadata.size } : null };
    },
    async find(b) {
      const u = await login(b), q = text(b.q, 40), c = q.toUpperCase().replace(/\s/g, '');
      const code = CODE.test(c) ? c : (await get('n/@' + q.toLowerCase().replace(/^@/, '')).catch(() => null))?.code, x = code && (await get(U(code)));
      if (!x || x.bl.includes(u.code)) throw new Fail(404, 'none', 'Niemand mit diesem Code oder Benutzernamen gefunden.');
      return { found: pub(x), self: x.code === u.code, state: u.fr.includes(x.code) ? 'friend' : u.out.includes(x.code) ? 'out' : u.in.includes(x.code) ? 'in' : '' };
    },
    async request(b) {
      const u = await login(b), to = target(b), x = await get(U(to));
      if (to === u.code) throw new Fail(400, 'self', 'Das ist dein eigener Code.');
      if (!x || x.bl.includes(u.code)) throw new Fail(404, 'none', 'Niemand mit diesem Code gefunden.');
      if (u.fr.includes(to) && x.fr.includes(u.code)) return { state: 'friend' };
      // Hat die andere Person schon gefragt, sind beide einverstanden
      if (u.in.includes(to) && x.out.includes(u.code)) return OPS.accept(b);
      if (u.out.length >= MAX.asks) throw new Fail(400, 'full', 'Du hast schon viele offene Anfragen.');
      if (x.in.length >= MAX.asks && !x.in.includes(u.code)) throw new Fail(400, 'full', 'Diese Person hat gerade zu viele offene Anfragen.');
      await upd(U(u.code), (y) => ({ ...y, out: uniq([...y.out, to]), bl: without(y.bl, to), fr: without(y.fr, to) }));
      await upd(U(to), (y) => (y.bl.includes(u.code) ? undefined : { ...y, in: uniq([...y.in, u.code]), fr: without(y.fr, u.code) }));
      return { state: 'out' };
    },
    async accept(b) {
      const u = await login(b), to = target(b), x = await get(U(to));
      if (!u.in.includes(to) || !x || !x.out.includes(u.code)) { await upd(U(u.code), (y) => ({ ...y, in: without(y.in, to) })); throw new Fail(404, 'gone', 'Diese Anfrage gibt es nicht mehr.'); }
      if (u.fr.length >= MAX.friends || x.fr.length >= MAX.friends) throw new Fail(400, 'full', `Mehr als ${MAX.friends} Freunde gehen nicht.`);
      await upd(U(to), (y) => ({ ...y, out: without(y.out, u.code), in: without(y.in, u.code), fr: uniq([...y.fr, u.code]) }));
      await upd(U(u.code), (y) => ({ ...y, in: without(y.in, to), out: without(y.out, to), fr: uniq([...y.fr, to]) }));
      return { state: 'friend' };
    },
    // Ablehnen, zurückziehen, entfernen: danach wissen beide Seiten nichts mehr voneinander
    async remove(b) {
      const u = await login(b), to = target(b), cut = (y, c) => ({ ...y, fr: without(y.fr, c), in: without(y.in, c), out: without(y.out, c), posts: y.posts.map((p) => ({ ...p, likes: without(p.likes, c) })) });
      await upd(U(u.code), (y) => { const n = cut(y, to); return b.block ? { ...n, bl: uniq([...n.bl, to]).slice(-200) } : n; });
      await upd(U(to), (y) => cut(y, u.code));
      return { ok: true };
    },
    async unblock(b) { const u = await login(b); await upd(U(u.code), (y) => ({ ...y, bl: [] })); return { ok: true }; },
    async post(b) {
      const u = await login(b), t = b.tour || {}, id = text(t.id, 60), date = /^\d{4}-\d\d-\d\d$/.test(t.date || '') ? t.date : day();
      if (!/^[\w-]{1,60}$/.test(id) || !text(t.title, 80)) throw new Fail(400, 'bad', 'Ungültige Tour');
      const p = { id, title: text(t.title, 80), region: text(t.region, 40), km: +num(t.km, 1000).toFixed(1), up: Math.round(num(t.up, 20000)), min: Math.round(num(t.min, 43200)), date, kind: KINDS.includes(t.kind) ? t.kind : 'other', key: /^[a-z]{1,4}:[\w.-]{1,60}$/i.test(t.key || '') ? t.key : null, text: text(t.text, 200) };
      await upd(U(u.code), (y) => { const old = y.posts.find((q) => q.id === id); return { ...y, posts: [{ ...p, at: old?.at || Date.now(), likes: old?.likes || [] }, ...y.posts.filter((q) => q.id !== id)].slice(0, MAX.posts) }; });
      return { ok: true };
    },
    async unpost(b) { const u = await login(b), id = text(b.id, 60); await upd(U(u.code), (y) => ({ ...y, posts: y.posts.filter((p) => p.id !== id) })); return { ok: true }; },
    async like(b) {
      const u = await login(b), to = target(b), id = text(b.id, 60), x = await get(U(to));
      if (!u.fr.includes(to) || !x?.fr.includes(u.code)) throw new Fail(403, 'friend', 'Das geht nur unter Freunden.');
      const r = await upd(U(to), (y) => ({ ...y, posts: y.posts.map((p) => (p.id === id ? { ...p, likes: b.on ? uniq([...(p.likes || []), u.code]) : without(p.likes, u.code) } : p)) })), p = r.posts.find((q) => q.id === id);
      if (!p) throw new Fail(404, 'gone', 'Diese Tour ist nicht mehr geteilt.');
      return { on: !!b.on, n: p.likes.length };
    },
    // Sicherung: nur Geheimtext. prev = Zeitpunkt der Sicherung, die das Gerät kennt. So überschreibt nie ein Gerät blind das andere
    async backup_put(b) {
      const u = await login(b), d = b.data || {};
      if (typeof d.ct !== 'string' || typeof d.iv !== 'string' || d.iv.length > 40 || !/^[A-Za-z0-9+/=]+$/.test(d.ct) || !/^[A-Za-z0-9+/=]+$/.test(d.iv)) throw new Fail(400, 'bad', 'Ungültige Sicherung');
      if (d.ct.length > MAX.backup) throw new Fail(413, 'big', 'Die Sicherung ist zu gross.');
      await count(`l/${day()}/bk-${u.code}`, LIMIT.backup);
      const k = 'b/' + u.code, r = await store.getWithMetadata(k, { type: 'json' }), at = Date.now();
      if ((r?.metadata?.at || 0) !== (+b.prev || 0)) throw new Fail(409, 'other', 'Es gibt eine neuere Sicherung von einem anderen Gerät.');
      const w = await store.setJSON(k, { iv: d.iv, ct: d.ct, z: d.z ? 1 : 0, at }, { metadata: { at, size: d.ct.length }, ...(r?.etag ? { onlyIfMatch: r.etag } : { onlyIfNew: true }) });
      if (w?.modified === false) throw new Fail(409, 'other', 'Ein anderes Gerät hat gerade gesichert.');
      return { at };
    },
    async backup_get(b) { const u = await login(b), d = await get('b/' + u.code); if (!d) throw new Fail(404, 'none', 'Es gibt noch keine Sicherung.'); return { data: d }; },
    async backup_del(b) { const u = await login(b); await store.delete('b/' + u.code); return { ok: true }; },
    async delete(b) {
      const u = await login(b);
      for (const c of uniq([...u.fr, ...u.in, ...u.out])) await upd(U(c), (y) => ({ ...y, fr: without(y.fr, u.code), in: without(y.in, u.code), out: without(y.out, u.code), posts: y.posts.map((p) => ({ ...p, likes: without(p.likes, u.code) })) }));
      await store.delete('b/' + u.code); if (u.handle) await freeHandle(u.handle, u.code); await store.delete(U(u.code));
      return { ok: true };
    }
  };
  // Zähler von früheren Tagen wegräumen (enthalten nur Tages-Prüfsummen, keine Adressen)
  const tidy = async () => { try { const { blobs } = await store.list({ prefix: 'l/' }); await Promise.all(blobs.filter((x) => !x.key.startsWith('l/' + day())).slice(0, 60).map((x) => store.delete(x.key))); } catch {} };

  return async (req, ctx) => {
    const H = cors(req), json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...H } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    if (req.method === 'GET') return json(200, { ok: true, v: 1 });
    if (req.method !== 'POST') return json(405, { error: 'method' });
    try {
      const raw = await req.text(); let b;
      if (raw.length > MAX.body) throw new Fail(413, 'big', 'Zu gross');
      try { b = JSON.parse(raw); } catch { throw new Fail(400, 'bad', 'Ungültige Anfrage'); }
      const op = Object.hasOwn(OPS, b?.op) ? OPS[b.op] : null;
      if (!op) throw new Fail(400, 'bad', 'Ungültige Anfrage');
      if (b.op !== 'backup_put' && raw.length > MAX.small) throw new Fail(413, 'big', 'Zu gross');
      const ip = (await hash(day() + '|' + (ctx?.ip || ''))).slice(0, 16);
      await count(`l/${day()}/${ip}`, LIMIT.ip);
      return json(200, await op(b, ip));
    } catch (e) {
      if (e instanceof Fail) return json(e.status, { error: e.error, text: e.message });
      console.error('Profil', e?.message);
      return json(500, { error: 'server', text: 'Der Dienst hat gerade einen Fehler. Versuch es später nochmals.' });
    }
  };
};

export default (req, ctx) => make(getStore({ name: 'profil', consistency: 'strong' }))(req, ctx);
export const config = { path: '/api/profil' };
