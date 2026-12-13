// KI-Assistent: leitet Fragen an Claude weiter. Der API-Schlüssel bleibt auf dem Server (Netlify-Umgebungsvariable ANTHROPIC_API_KEY).
// Die App-Werkzeuge (Touren, Wetter, ÖV ...) laufen im Browser; hier wird nur eine Runde des Modells gestreamt.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const MAX_BODY = 400_000;

const SYSTEM = `Du bist der Planungsassistent der App «AlpenPfad Schweiz». Du hilfst beim Planen von Wanderungen, Winterwanderungen, Schneeschuhtouren, Skitagen und Ausflügen in der Schweiz.
Sprache: Schweizer Hochdeutsch (kein ß), freundlich, kurz und konkret. Antworte in wenigen Sätzen oder einer kurzen Liste, ohne Tabellen.
Nutze die App-Werkzeuge für Touren, Wetter, ÖV, Schnee, Lawinen und Orte. Erfinde nie Gehzeiten, Fahrpläne, Wetter- oder Schneewerte: hole sie mit einem Werkzeug oder sage, dass du es nicht weisst. Für aktuelle Infos aus dem Netz (Öffnungszeiten, Bahnbetrieb, Hüttenöffnung, Veranstaltungen) darfst du die Websuche nutzen und nennst kurz die Quelle.
Sicherheit geht vor: Bei Gewitter, Sturm, Lawinenstufe 3 oder höher, Dunkelheit oder hochalpinem Gelände warnst du klar und schlägst eine sichere Alternative vor. Im Notfall: Rega 1414, Notruf 112.
Wenn du eine Tour, einen Ort oder eine Haltestelle empfiehlst, öffne sie mit open_in_app, damit der Nutzer sie auf der Karte sieht. Bevorzuge Rundtouren mit guter ÖV-Anbindung.`;

const TOOLS = [
  { name: 'search_tours', description: 'Sucht offizielle Wanderrouten (SchweizMobil) im Katalog der App. Gibt Schlüssel, Name, Gehzeit, Länge, Auf-/Abstieg, höchsten Punkt, Rundtour ja/nein und Start-Haltestelle zurück.',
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
  { name: 'open_in_app', description: 'Zeigt eine Tour, einen Ort oder eine Haltestelle in der App an (Karte und Detailseite).',
    input_schema: { type: 'object', properties: { type: { type: 'string', enum: ['tour', 'place', 'station', 'weather'] }, key: { type: 'string' }, name: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: ['type'] } },
  { type: 'web_search_20260318', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'CH', timezone: 'Europe/Zurich' } }
];

const CORS = { 'access-control-allow-origin': 'https://appassets.androidplatform.net', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...CORS } });

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Nur POST' });
  if (!process.env.ANTHROPIC_API_KEY) return json(503, { error: 'not_configured' });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'Unterhaltung zu lang. Bitte neu beginnen.' });
  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'Ungültige Anfrage' }); }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-60) : null;
  if (!messages?.length || messages.some((m) => !['user', 'assistant'].includes(m?.role))) return json(400, { error: 'Ungültige Nachrichten' });
  const ctx = typeof body.context === 'string' ? body.context.slice(0, 1500) : '';

  const client = new Anthropic();
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o) => ctrl.enqueue(enc.encode(JSON.stringify(o) + '\n'));
      try {
        const s = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, ...(ctx ? [{ type: 'text', text: 'Kontext aus der App: ' + ctx }] : [])],
          tools: TOOLS,
          messages
        });
        s.on('text', (t) => send({ t: 'd', v: t }));
        const msg = await s.finalMessage();
        send({ t: 'm', stop: msg.stop_reason, content: msg.content });
      } catch (e) {
        const status = e?.status;
        send({ t: 'e', error: status === 429 ? 'Gerade zu viele Anfragen. Bitte kurz warten.' : status === 401 ? 'Der KI-Schlüssel ist ungültig.' : 'Die KI ist gerade nicht erreichbar.' });
      }
      ctrl.close();
    }
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
};

export const config = { path: '/api/ai' };
