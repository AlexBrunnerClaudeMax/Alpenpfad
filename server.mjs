/**
 * AlpenPfad Schweiz – lokaler Server (ohne externe Abhängigkeiten)
 * Starten mit:  node server.mjs              (nur dieser PC: http://localhost:8080)
 *               HOST=0.0.0.0 node server.mjs (auch Handys im Heim-WLAN)
 *
 * /api/proxy?url=... ist ein eng begrenzter Proxy: nur http(s) und nur die Dienste in
 * ALLOWED_PROXY_HOSTS. Die App selbst braucht ihn nicht, sie läuft auf jedem statischen Server.
 */

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
};

// Gleiche Liste wie in start-server.ps1
export const ALLOWED_PROXY_HOSTS = new Set([
  'brouter.de',
  'routing.openstreetmap.de',
  'aws.slf.ch',
  'api3.geo.admin.ch',
  'overpass-api.de',
  'overpass.kumi.systems',
  'transport.opendata.ch',
  'api.open-meteo.com'
]);

// Nur Seiten von diesem PC oder aus dem eigenen Heimnetz dürfen per Skript zugreifen
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d{1,5})?$/i;
const corsFor = (req) => {
  const o = req.headers.origin;
  return o && LOCAL_ORIGIN.test(o) ? { 'Access-Control-Allow-Origin': o, Vary: 'Origin' } : {};
};

// Interne Dateien nie ausliefern (Skripte, Archive, Werkzeuge, versteckte Ordner)
const BLOCKED = /(^|\/)\.|\.(ps1|bat|cmd|exe|zip|log|mjs|toml)$|^\/(node_modules|netlify|android|ios)(\/|$)/i;

function sendJson(res, status, obj, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(obj));
}

export function checkProxyTarget(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return { status: 400, error: 'Ungültige Ziel-URL' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { status: 400, error: 'Nur http und https erlaubt' };
  if (u.username || u.password) return { status: 400, error: 'Zugangsdaten in der URL sind nicht erlaubt' };
  if (!ALLOWED_PROXY_HOSTS.has(u.hostname.toLowerCase())) return { status: 403, error: 'Host nicht in der Proxy-Freigabeliste' };
  return { url: u };
}

function handleProxy(req, reqUrl, res) {
  const cors = corsFor(req);
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Nur GET' }, cors);
  const param = reqUrl.searchParams.get('url');
  if (!param) return sendJson(res, 400, { error: 'Parameter url fehlt' }, cors);
  const chk = checkProxyTarget(param);
  if (!chk.url) return sendJson(res, chk.status, { error: chk.error }, cors);
  const client = chk.url.protocol === 'https:' ? https : http;
  const proxyReq = client.get(chk.url, { headers: { 'User-Agent': 'AlpenPfad-Schweiz/3.12 (Tourenplanung Schweiz)', Accept: '*/*' }, timeout: 12000 }, (proxyRes) => {
    // Weiterleitungen nicht folgen (könnten auf andere Hosts zeigen)
    if ((proxyRes.statusCode || 0) >= 300 && (proxyRes.statusCode || 0) < 400) { proxyRes.resume(); return sendJson(res, 502, { error: 'Weiterleitung nicht erlaubt' }, cors); }
    res.writeHead(proxyRes.statusCode || 200, {
      'Content-Type': proxyRes.headers['content-type'] || 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      ...cors
    });
    proxyRes.pipe(res);
  });
  proxyReq.on('error', () => { if (!res.headersSent) sendJson(res, 502, { error: 'Externer Dienst nicht erreichbar' }, cors); else res.end(); });
  proxyReq.on('timeout', () => { proxyReq.destroy(); if (!res.headersSent) sendJson(res, 504, { error: 'Zeitüberschreitung beim externen Dienst' }, cors); });
}

const server = http.createServer((req, res) => {
  let reqUrl;
  try { reqUrl = new URL(req.url || '/', 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...corsFor(req), 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'content-type' }); return res.end(); }
  if (reqUrl.pathname === '/api/health') return sendJson(res, 200, { status: 'ok', proxy: true }, corsFor(req));
  if (reqUrl.pathname === '/api/proxy') return handleProxy(req, reqUrl, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }

  let p;
  try { p = decodeURIComponent(reqUrl.pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  if (BLOCKED.test(p) || p.includes('\0')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Datei nicht gefunden'); }
  const filePath = path.resolve(ROOT, '.' + p);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end('Zugriff verweigert'); }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(err.code === 'ENOENT' || err.code === 'EISDIR' ? 'Datei nicht gefunden' : 'Interner Serverfehler');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...corsFor(req) });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => {
    console.log(`\nAlpenPfad Schweiz läuft auf: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    if (HOST === '0.0.0.0') console.log('   Auch im Heim-WLAN erreichbar (HOST=0.0.0.0).');
    console.log('   Beenden mit Ctrl+C.\n');
  });
}
