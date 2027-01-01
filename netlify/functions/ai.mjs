// KI der App: leitet Fragen an Claude weiter. Läuft über das Netlify AI Gateway: Netlify setzt Schlüssel und Adresse selbst ein
// und zieht die Kosten vom Netlify-Guthaben ab. Damit das Guthaben (und die Website) nie leerläuft, gibt es eine Grenze pro Tag und Monat.
// Die Werkzeuge (Touren, Wetter, ÖV ...) laufen im Browser; hier wird nur eine Runde des Modells gestreamt
// (NDJSON: {t:'d'} Text, {t:'m'} fertige Nachricht, {t:'e'} Fehler). Auftrag und Werkzeuge: js/ai-prompt.js, gleich wie in der App.
import Anthropic from '@anthropic-ai/sdk';
import { getStore } from '@netlify/blobs';
import '../../js/ai-prompt.js';

const { system: SYSTEM, reqOpts } = globalThis.AP_PROMPT;
const MODEL = 'claude-haiku-5-5';
// USD pro Million Tokens: Eingabe, Ausgabe, in den Zwischenspeicher, aus dem Zwischenspeicher (über 100'000 Tokens gilt der fünffache Preis)
const PRICE = { in: 0.1, out: 0.5, write: 0.125, read: 0.01 };
const SEARCH = 0.01; // USD pro Websuche
// 1 USD sind 180 Netlify-Credits: 0.60 USD im Monat = 108 von 300 Credits
const MONTH_USD = +(process.env.KI_MONAT_USD || 0.6), DAY_USD = +(process.env.KI_TAG_USD || 0.12), DAY_CALLS = 150;
// Fair-Use-Schutzlimit für eingeloggte Pro-Nutzer (inkl. Lifetime), damit KI-Kosten planbar bleiben
const PRO_MONTH_CALLS = +(process.env.KI_PRO_MONAT_CALLS || 150);
const MAX_BODY = 400_000;

const ALLOWED = [/^https:\/\/alexbrunnerclaudemax\.github\.io$/, /^https:\/\/([a-z0-9-]+--)?alpenpfad-schweiz\.netlify\.app$/, /^https?:\/\/localhost(:\d+)?$/, /^capacitor:\/\/localhost$/, /^https:\/\/appassets\.androidplatform\.net$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^https?:\/\/(192\.168|10\.\d{1,3})\.\d{1,3}\.\d{1,3}(:\d+)?$/];
const cors = (req) => {
  const o = req.headers.get('origin') || '';
  const h = { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400', vary: 'Origin' };
  if (o && ALLOWED.some((r) => r.test(o))) h['access-control-allow-origin'] = o;
  return h;
};

// Pro gilt nur aus app_metadata: user_metadata kann jede Person selbst ändern.
// Prüft optionales Supabase-Login (Bearer-Token), sobald SUPABASE_URL + SUPABASE_ANON_KEY gesetzt sind
const verifyUser = async (req) => {
  const auth = req.headers.get('authorization') || '';
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!auth.startsWith('Bearer ') || !url || !key) return null;
  try {
    const r = await fetch(url.replace(/\/+$/, '') + '/auth/v1/user', { headers: { authorization: auth, apikey: key } });
    if (!r.ok) return null;
    const u = await r.json();
    return u?.id ? { id: u.id, pro: !!u.app_metadata?.pro } : null;
  } catch { return null; }
};

// Veraltete Tages-Keys (> 2 Tage alt) in Netlify Blobs aufräumen (Datenminimierung)
const pruneOldDays = async (store, today) => {
  try {
    const cut = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
    const list = await store.list({ prefix: 'd-' });
    for (const b of (list?.blobs || [])) {
      const k = b.key || '';
      if (/^d-\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(2) < cut && k !== 'd-' + today) {
        await store.delete(k).catch(() => {});
      }
    }
  } catch {}
};

const usd = (u = {}) => {
  const i = u.input_tokens || 0, w = u.cache_creation_input_tokens || 0, r = u.cache_read_input_tokens || 0, f = i + w + r > 100_000 ? 5 : 1;
  return (f * (i * PRICE.in + w * PRICE.write + r * PRICE.read + (u.output_tokens || 0) * PRICE.out)) / 1e6 + (u.server_tool_use?.web_search_requests || 0) * SEARCH;
};
const day = () => new Date().toISOString().slice(0, 10);
const book = () => getStore({ name: 'ki-budget', consistency: 'strong' });
// Adresse nur als Tages-Prüfsumme zählen, nie speichern
const who = async (ip) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day() + '|' + ip))).toString('hex').slice(0, 16);
const read = async (s, k) => (await s.getWithMetadata(k, { type: 'json' }).catch(() => null)) || { data: null, etag: null };
// Zählen, auch wenn zwei Anfragen gleichzeitig kommen: nur schreiben, wenn sich nichts geändert hat, sonst nochmals
const add = async (s, k, fn) => {
  for (let n = 0; n < 5; n++) {
    const { data, etag } = await read(s, k), next = fn(data || {});
    const r = await s.setJSON(k, next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (r?.modified !== false) return next;
  }
  return null;
};

export default async (req, ctx) => {
  const CORS = cors(req);
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const ready = !!process.env.ANTHROPIC_API_KEY;
  if (req.method === 'GET') return json(200, { ok: true, configured: ready, v: 2 });
  if (req.method !== 'POST') return json(405, { error: 'Nur GET und POST' });
  if (!ready) return json(503, { error: 'not_configured' });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'Unterhaltung zu lang. Bitte neu beginnen.' });
  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'Ungültige Anfrage' }); }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-80) : null;
  if (!messages?.length || messages.some((m) => !['user', 'assistant'].includes(m?.role))) return json(400, { error: 'Ungültige Nachrichten' });
  const extra = typeof body.context === 'string' ? body.context.slice(0, 3000) : '';

  // Budget prüfen. Ist der Zähler nicht lesbar, wird nichts ausgegeben.
  const store = book(), D = day(), M = D.slice(0, 7), id = await who(ctx?.ip || '');
  const user = await verifyUser(req);
  // Vor der Antwort einen Betrag reservieren und danach berichtigen: so zählt auch, was mittendrin abbricht
  const hold = usd({ cache_creation_input_tokens: Math.ceil(raw.length / 3) + 7000, output_tokens: 3000 });
  let d;
  try {
    const m = (await store.get('m-' + M, { type: 'json' })) || {};
    if ((m.usd || 0) >= MONTH_USD) return json(429, { error: 'budget', text: 'Das KI-Budget für diesen Monat ist aufgebraucht.' });
    if (user?.id) {
      const uk = `u-${M}-${user.id.slice(0, 24)}`;
      const u = (await store.get(uk, { type: 'json' })) || {};
      if ((u.n || 0) >= PRO_MONTH_CALLS) return json(429, { error: 'fairuse', text: `Dein monatliches Fair-Use-Kontingent (${PRO_MONTH_CALLS} Anfragen) ist erreicht. Nächsten Monat geht es weiter.` });
      await add(store, uk, (x) => ({ n: (x.n || 0) + 1 }));
    }
    const t = (await store.get('d-' + D, { type: 'json' })) || {};
    const isNewDay = !t.n;
    if ((t.usd || 0) >= DAY_USD || (t.ip?.[id] || 0) >= DAY_CALLS) return json(429, { error: 'budget', text: 'Das KI-Budget für heute ist aufgebraucht. Morgen geht es weiter.' });
    d = await add(store, 'd-' + D, (x) => ({ usd: (x.usd || 0) + hold, n: (x.n || 0) + 1, ip: { ...(x.ip || {}), [id]: (x.ip?.[id] || 0) + 1 } })) && await add(store, 'm-' + M, (x) => ({ usd: (x.usd || 0) + hold }));
    if (isNewDay) pruneOldDays(store, D);
  } catch (e) { console.error('Budget', e?.message); }
  if (!d) return json(503, { error: 'budget', text: 'Die KI ist gerade nicht erreichbar.' });
  const settle = (cost) => Promise.all(['m-' + M, 'd-' + D].map((k) => add(store, k, (x) => ({ ...x, usd: +Math.max(0, (x.usd || 0) + cost - hold).toFixed(6) })))).catch((e) => console.error('Budget', e?.message));

  const client = new Anthropic({ maxRetries: 1 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o) => { try { ctrl.enqueue(enc.encode(JSON.stringify(o) + '\n')); } catch {} };
      let opts = reqOpts(MODEL, false), sent = false;
      try {
        for (let n = 0; ; n++) {
          try {
            const s = client.messages.stream({
              model: MODEL,
              max_tokens: 8000,
              ...opts,
              cache_control: { type: 'ephemeral' },
              system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, ...(extra ? [{ type: 'text', text: 'Angaben aus der App:\n' + extra }] : [])],
              messages
            });
            s.on('text', (t) => { sent = true; send({ t: 'd', v: t }); });
            const msg = await s.finalMessage();
            await settle(usd(msg.usage));
            send({ t: 'm', stop: msg.stop_reason, content: msg.content, usage: msg.usage });
            break;
          } catch (e) {
            // Lehnt das Gateway die Websuche ab, geht es ohne sie weiter
            if (e?.status === 400 && !n && !sent && /web_search|tool/i.test(e.message || '')) { console.warn('ohne Websuche:', e.message); opts = { ...opts, tools: opts.tools.filter((t) => t.name !== 'web_search') }; continue; }
            throw e;
          }
        }
      } catch (e) {
        console.error('KI', e?.status, e?.message);
        if (e?.status && !sent) await settle(0); // abgelehnt: kostet nichts
        send({ t: 'e', code: e?.status || 0, error: e?.status === 429 ? 'Gerade zu viele Anfragen. Bitte kurz warten.' : 'Die KI ist gerade nicht erreichbar.' });
      }
      try { ctrl.close(); } catch {}
    }
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
};

export const config = { path: '/api/ai' };
