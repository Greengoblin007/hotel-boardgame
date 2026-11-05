#!/usr/bin/env node
// Pasa una traducción en JSON (clave: el español) a src/game/locales/<lang>.ts.
// Uso: node scripts/i18n_import.mjs fr ruta/fr.json
import { readFileSync, writeFileSync } from 'node:fs';
const [lang, file] = process.argv.slice(2);
const names = { fr: 'francés', de: 'alemán', it: 'italiano', pt: 'portugués (de Brasil)' };
const data = JSON.parse(readFileSync(file, 'utf8'));
const body = Object.entries(data).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
const out = new URL(`../src/game/locales/${lang}.ts`, import.meta.url).pathname;
writeFileSync(out, `// Traducción al ${names[lang] ?? lang} (clave: el texto en español). Generado con scripts/i18n_import.mjs;\n// para ver lo que falta: node scripts/i18n_keys.mjs --missing ${lang}\nexport const ${lang}: Record<string, string> = {\n${body}\n};\n`);
console.log(`${Object.keys(data).length} frases → ${out}`);
