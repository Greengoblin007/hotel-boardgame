// Textos en varios idiomas.
//
// En el código, cada texto se escribe en español y en inglés: tr('Tirar el dado', 'Roll the die').
// Los demás idiomas (francés, alemán…) son tablas aparte, en src/game/locales/, con el
// español como clave; si falta una frase, sale en inglés.
//
// Los textos con datos dentro (nombres, precios…) son plantillas: '{who} compra el terreno
// por {price}', con los datos aparte. Así cada idioma ordena la frase a su manera.
//
// Los mensajes del motor (registro, avisos) se guardan en el estado con los dos idiomas
// separados por un carácter invisible, y los datos detrás en JSON: el estado (partidas
// guardadas, servidor) no depende del idioma de quien lo mire. Lo antiguo, ya escrito
// en español e inglés, se sigue viendo (en los idiomas nuevos, en inglés).

import { de } from './locales/de';
import { fr } from './locales/fr';
import { it } from './locales/it';
import { pt } from './locales/pt';

export const LANGS = ['es', 'en', 'fr', 'de', 'it', 'pt'] as const;
export type Lang = (typeof LANGS)[number];
/** Nombre de cada idioma en ese idioma (para el selector). */
export const LANG_NAMES: Record<Lang, string> = { es: 'Español', en: 'English', fr: 'Français', de: 'Deutsch', it: 'Italiano', pt: 'Português' };
export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

const TABLES: Partial<Record<Lang, Record<string, string>>> = { fr, de, it, pt };

export const SEP = '\u001f';

/** Un dato de una plantilla: texto, número, dinero ({ m }) o una lista de nombres ({ l }: «A, B y C»). */
export type Param = string | number | { m: number } | { l: string[] };
export type Params = Record<string, Param>;

/** Mensaje del motor en todos los idiomas (español, inglés y, si es plantilla, sus datos). */
export const bi = (es: string, en: string, params?: Params) =>
  params ? `${es}${SEP}${en}${SEP}${JSON.stringify(params)}` : `${es}${SEP}${en}`;

/** La frase en `lang`: el español o el inglés tal cual; los demás, de su tabla (o en inglés). */
export function translate(es: string, en: string, lang: Lang): string {
  if (lang === 'es') return es;
  if (lang === 'en') return en;
  return TABLES[lang]?.[es] ?? en;
}

/** Rellena una plantilla con sus datos, en el formato de `lang`. */
export function fill(template: string, params: Params, lang: Lang): string {
  return template.replace(/\{(\w+)\}/g, (all, k: string) => {
    const v = params[k];
    if (v === undefined) return all;
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') return pickLang(v, lang); // (puede ser otro mensaje en varios idiomas)
    if ('m' in v) return moneyIn(v.m, lang);
    return listIn(v.l, lang);
  });
}

/** Un mensaje del motor (o un texto normal) en `lang`. */
export function pickLang(text: string, lang: Lang): string {
  if (!text.includes(SEP)) return text;
  const [es, en, json] = text.split(SEP);
  const t = translate(es, en ?? es, lang);
  if (!json) return t;
  try { return fill(t, JSON.parse(json) as Params, lang); } catch { return t; }
}

/** Dinero: $1.800 (es, de, it, pt), $1,800 (en), $1 800 (fr). */
export function moneyIn(n: number, lang: Lang): string {
  const sign = n < 0 ? '-' : '';
  const sep = lang === 'en' ? ',' : lang === 'fr' ? ' ' : '.';
  return `${sign}$${String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, sep)}`;
}

/** Dinero en inglés: $1,800. */
export const moneyEn = (n: number) => moneyIn(n, 'en');

const AND: Record<Lang, string> = { es: 'y', en: 'and', fr: 'et', de: 'und', it: 'e', pt: 'e' };
/** «A y B», «A, B y C» en cada idioma. */
export function listIn(names: string[], lang: Lang): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${AND[lang]} ${names[names.length - 1]}`;
}
