// Baut dist/: nur die Dateien, die die Web-App wirklich braucht (gleiche Regeln wie verify-all.ps1).
// Aufruf: node tools/build-dist.mjs   (Netlify macht das beim Hochladen automatisch)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'dist-list.json'), 'utf8'));

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  if (fs.existsSync(path.join(OUT, 'index.html'))) { console.log('dist/ ist schon fertig gebaut.'); process.exit(0); }
  console.error('index.html fehlt.'); process.exit(1);
}

// Aktive Module genau in der Reihenfolge von index.html
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const js = [...html.matchAll(/<script[^>]*\ssrc="(js\/[^"]+\.js)"/g)].map((m) => m[1]);
const files = new Set([...list.rootFiles, ...list.css, ...list.vendor, ...js, ...list.extraJs]);
for (const f of list.optionalRootFiles) if (fs.existsSync(path.join(ROOT, f))) files.add(f);
for (const f of fs.readdirSync(path.join(ROOT, 'data'))) if (f.endsWith('.json') && !list.dataExclude.includes(f)) files.add('data/' + f);
for (const d of list.dirs) for (const f of fs.readdirSync(path.join(ROOT, d))) if (fs.statSync(path.join(ROOT, d, f)).isFile()) files.add(d + '/' + f);

fs.rmSync(OUT, { recursive: true, force: true });
let n = 0, bytes = 0;
for (const f of [...files].sort()) {
  const src = path.join(ROOT, f);
  if (!fs.existsSync(src)) { console.error('Fehlt: ' + f); process.exit(1); }
  const dst = path.join(OUT, f);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  n++; bytes += fs.statSync(src).size;
}
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`dist/ gebaut: ${n} Dateien, ${(bytes / 1048576).toFixed(1)} MB, ${js.length} Module aus index.html.`);
