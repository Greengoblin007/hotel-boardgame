#!/usr/bin/env node
// Lista todas las frases del juego (español → inglés) que hay que traducir a los demás
// idiomas: las de tr(…), bi(…), las frases de la IA ([es, en]) y los consejos.
// Uso: node scripts/i18n_keys.mjs [--missing fr]   (con --missing, solo las que faltan en ese idioma)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'locales') walk(p); } else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
walk(join(ROOT, 'src')); walk(join(ROOT, 'server'));

// Un literal de cadena JS ('…' o "…") en la posición i; devuelve [texto, fin] o null.
function str(s, i) {
  const q = s[i];
  if (q !== "'" && q !== '"') return null;
  let out = '';
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { const n = s[j + 1]; out += n === 'n' ? '\n' : n; j++; continue; }
    if (c === q) return [out, j + 1];
    out += c;
  }
  return null;
}
const ws = (s, i) => { while (/\s/.test(s[i])) i++; return i; };

const keys = new Map();
for (const f of files) {
  const s = readFileSync(f, 'utf8');
  // tr('es', 'en'…), bi('es', 'en'…), y pares [ 'es', 'en' ] (frases de la IA, consejos).
  const re = /\b(?:tr|bi)\(\s*|\[\s*(?=['"])/g;
  let m;
  while ((m = re.exec(s))) {
    let i = m.index + m[0].length;
    i = ws(s, i);
    const a = str(s, i); if (!a) continue;
    i = ws(s, a[1]); if (s[i] !== ',') continue;
    i = ws(s, i + 1);
    const b = str(s, i); if (!b) continue;
    // Un par [ 'a', 'b' ] solo si se cierra ahí (si no, es una lista cualquiera).
    if (m[0].startsWith('[')) { let k = ws(s, b[1]); if (s[k] === ',') k = ws(s, k + 1); if (s[k] !== ']') continue; if (!/[a-záéíóúñ]/i.test(a[0])) continue; }
    if (!keys.has(a[0])) keys.set(a[0], b[0]);
  }
}
const miss = process.argv.indexOf('--missing');
let entries = [...keys];
if (miss > 0) {
  const lang = process.argv[miss + 1];
  const src = readFileSync(join(ROOT, 'src/game/locales', `${lang}.ts`), 'utf8');
  const have = new Set();
  const re2 = /^\s*(['"])((?:\\.|(?!\1).)*)\1\s*:/gm;
  let m2;
  while ((m2 = re2.exec(src))) have.add(m2[2].replace(/\\(.)/g, '$1'));
  entries = entries.filter(([es]) => !have.has(es));
}
console.log(JSON.stringify(Object.fromEntries(entries), null, 1));
console.error(`${entries.length} frases`);
