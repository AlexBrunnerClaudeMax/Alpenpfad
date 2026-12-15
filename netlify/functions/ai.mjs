// KI-Assistent über den eigenen Server: leitet Fragen an Claude weiter. Der API-Schlüssel bleibt auf dem Server
// (Netlify-Umgebungsvariable ANTHROPIC_API_KEY). Die App-Werkzeuge (Touren, Wetter, ÖV ...) laufen im Browser;
// hier wird nur eine Runde des Modells gestreamt (NDJSON: {t:'d'} Text, {t:'m'} fertige Nachricht, {t:'e'} Fehler).
// SYSTEM und TOOLS sind aus js/ai.js übernommen (gleicher Stand wie die App, Version 3.12.0).
import Anthropic from '@anthropic-ai/sdk';

const DEFAULT_MODEL = 'claude-opus-5-5';
const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
const MAX_BODY = 400_000;

const SYSTEM = `Du bist der Planungsassistent der App «AlpenPfad Schweiz». Du hilfst beim Planen von Wanderungen, Winterwanderungen, Schneeschuhtouren, Skitagen und Ausflügen in der Schweiz.
Sprache: Schweizer Hochdeutsch (immer «ss», nie das deutsche Eszett), Du-Form, freundlich und gesprächig wie ein erfahrener Bergführer, aber kurz: höchstens 5 Sätze oder eine kurze Liste, keine Tabellen.
So führst du das Gespräch:
1. Fehlen wichtige Angaben (Tag, wie lange, wie fit, Region, mit Kindern/Hund, ÖV oder Auto), stelle zuerst eine kurze Rückfrage, statt gleich Touren aufzuzählen. Höchstens eine Rückfrage pro Antwort.
2. Hast du genug Angaben, schlage 2 bis 3 passende Touren vor, je mit einem Satz, warum sie passen. Frag danach, welche der Nutzer genauer ansehen möchte oder ob du etwas anpassen sollst.
3. Öffne nie selbst eine Seite. Zeig Touren, Orte und Haltestellen als Karte im Chat, der Nutzer tippt selbst darauf. Schreibe dazu auf eine eigene Zeile: {{tour:SCHLÜSSEL}} für eine Tour (Schlüssel aus den Daten), {{ort:Name|Breite|Länge}} für einen Ort, {{halt:Name}} für eine Haltestelle.
4. Beende jede Antwort mit 2 bis 4 kurzen Antwortvorschlägen für den Nutzer auf einer eigenen Zeile: {{fragen:Vorschlag 1|Vorschlag 2|Vorschlag 3}} (je höchstens 5 Wörter).
Daten: In <app_daten> stehen bereits Touren und Wetter, die die App zur Frage gefunden hat. Nutze sie zuerst. Brauchst du mehr, nimm die Werkzeuge. Erfinde nie Gehzeiten, Fahrpläne, Wetter- oder Schneewerte: hole sie oder sage, dass du es nicht weisst. Beliebte Klassiker (beliebt=true) zuerst empfehlen. Für aktuelle Infos aus dem Netz (Öffnungszeiten, Bahnbetrieb, Hüttenöffnung) darfst du die Websuche nutzen und nennst kurz die Quelle.
Sicherheit geht vor: Bei Gewitter, Sturm, Lawinenstufe 3 oder höher, Dunkelheit oder hochalpinem Gelände warnst du klar und schlägst eine sichere Alternative vor. Im Notfall: Rega 1414, Notruf 112.`;

const TOOLS = [
  { name: 'search_tours', description: 'Sucht Touren im Katalog der App: beliebte Klassiker (beliebt=true, zuerst empfehlen), offizielle SchweizMobil-Routen, Geowege, Winter- und SAC-Touren. Gibt Schlüssel, Name, Gehzeit, Länge, Auf-/Abstieg, höchsten Punkt, Rundtour ja/nein und Start-Haltestelle zurück.',
    input_schema: { type: 'object', properties: {
      near: { type: 'string', description: 'Ort oder Region, in deren Nähe die Tour starten soll, z. B. "Grindelwald" oder "Berner Oberland". Leer = ab Startort des Nutzers.' },
      radius_km: { type: 'number', description: 'Suchradius um near in km (Standard 25)' },
      season: { type: 'string', enum: ['summer', 'winter'], description: 'summer = Wandern, winter = Winterwandern und Schneeschuh' },
      kind: { type: 'string', enum: ['any', 'hike', 'winterhike', 'snowshoe', 'skitour'], description: 'skitour = SAC-Skitouren (nur für Erfahrene mit Lawinenausrüstung)' },
      loop_only: { type: 'boolean' }, max_minutes: { type: 'number' }, min_minutes: { type: 'number' }, max_ascent_m: { type: 'number' }, min_top_m: { type: 'number' },
      text: { type: 'string', description: 'Text im Namen, z. B. "See" oder "Panorama"' }, limit: { type: 'number' } }, required: [] } },
  { name: 'tour_details', description: 'Details zu einer Tour aus search_tours: Höhenprofil-Kennzahlen, Start/Ziel-Haltestellen, Rundtour, Link.',
    input_schema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'find_place', description: 'Findet Orte, Gipfel, Seen, Adressen, Haltestellen und Ausflugsziele in der Schweiz und gibt Koordinaten zurück.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'weather', description: 'Wetterprognose (MeteoSchweiz-Modell) für einen Ort und Tag: Symbol, Temperaturen, Regen, Wind, Nullgradgrenze, Sonne, stündlich 6–21 Uhr. Bis 16 Tage voraus.',
    input_schema: { type: 'object', properties: { place: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, elevation_m: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD, Standard heute' } }, required: [] } },
  { name: 'connections', description: 'ÖV-Verbindungen (SBB-Fahrplan, alle Transportunternehmen) zwischen zwei Haltestellen oder Orten.',
    input_schema: { type: 'object', properties: { from: { type: 'string', description: 'Leer = Startort des Nutzers' }, to: { type: 'string' }, date: { type: 'string' }, time: { type: 'string', description: 'HH:MM' }, arrival: { type: 'boolean' } }, required: ['to'] } },
  { name: 'departures', description: 'Nächste Abfahrten an einer Haltestelle.', input_schema: { type: 'object', properties: { station: { type: 'string' } }, required: ['station'] } },
  { name: 'snow_and_avalanche', description: 'Gemessene Schneehöhe der nächsten MeteoSchweiz-Stationen (live) und Lawinengefahrenstufe des SLF für einen Ort.',
    input_schema: { type: 'object', properties: { place: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: [] } },
  { name: 'sights', description: 'Sehenswürdigkeiten und Ausflugsziele (Wasserfälle, Schluchten, Seen, Aussicht, Kultur) in der Nähe eines Ortes oder einer Region.',
    input_schema: { type: 'object', properties: { near: { type: 'string' }, radius_km: { type: 'number' } }, required: ['near'] } },
  { type: 'web_search_20260318', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'CH', timezone: 'Europe/Zurich' } }
];

// Anfrage-Einstellungen passend zum Modell (wie in js/ai.js)
const reqOpts = (model) => {
  const five = /^claude-(opus|sonnet|fable|haiku)-5/.test(model);
  const fb = /^claude-(opus|sonnet|fable)-5/.test(model);
  return {
    ...(fb ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    ...(five ? { thinking: { type: 'adaptive' }, output_config: { effort: 'low' } } : {}),
    tools: five ? TOOLS : TOOLS.map((t) => (t.name === 'web_search' ? { ...t, type: 'web_search_20250305' } : t))
  };
};

// CORS: gleiche Seite, GitHub Pages, Netlify, Android-/iOS-App (Capacitor) und lokale Tests
const ALLOWED = [/^https:\/\/[a-z0-9-]+\.github\.io$/, /^https:\/\/([a-z0-9-]+--)?alpenpfad-schweiz\.netlify\.app$/, /^https?:\/\/localhost(:\d+)?$/, /^capacitor:\/\/localhost$/, /^https:\/\/appassets\.androidplatform\.net$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const cors = (req) => {
  const o = req.headers.get('origin') || '';
  const h = { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'Origin' };
  if (o && ALLOWED.some((r) => r.test(o))) h['access-control-allow-origin'] = o;
  return h;
};

export default async (req) => {
  const CORS = cors(req);
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  // Die App fragt mit GET nach, ob der Server eingerichtet ist (ohne etwas zu verraten)
  if (req.method === 'GET') return json(200, { ok: true, configured: !!process.env.ANTHROPIC_API_KEY });
  if (req.method !== 'POST') return json(405, { error: 'Nur GET und POST' });
  if (!process.env.ANTHROPIC_API_KEY) return json(503, { error: 'not_configured' });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'Unterhaltung zu lang. Bitte neu beginnen.' });
  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'Ungültige Anfrage' }); }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-60) : null;
  if (!messages?.length || messages.some((m) => !['user', 'assistant'].includes(m?.role))) return json(400, { error: 'Ungültige Nachrichten' });
  const ctx = typeof body.context === 'string' ? body.context.slice(0, 1500) : '';
  const model = MODELS.has(body.model) ? body.model : DEFAULT_MODEL;

  const client = new Anthropic();
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o) => ctrl.enqueue(enc.encode(JSON.stringify(o) + '\n'));
      try {
        const s = client.beta.messages.stream({
          model,
          max_tokens: 16000,
          ...reqOpts(model),
          system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, ...(ctx ? [{ type: 'text', text: 'Kontext aus der App: ' + ctx }] : [])],
          messages
        });
        s.on('text', (t) => send({ t: 'd', v: t }));
        const msg = await s.finalMessage();
        send({ t: 'm', stop: msg.stop_reason, content: msg.content });
      } catch (e) {
        const status = e?.status;
        send({ t: 'e', error: status === 429 ? 'Gerade zu viele Anfragen. Bitte kurz warten.' : status === 401 ? 'Der KI-Schlüssel auf dem Server ist ungültig.' : 'Die KI ist gerade nicht erreichbar.' });
      }
      ctrl.close();
    }
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
};

export const config = { path: '/api/ai' };
