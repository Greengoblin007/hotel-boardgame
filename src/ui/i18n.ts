import { useSyncExternalStore } from 'react';
import { fill, isLang, LANGS, moneyIn, pickLang, translate, type Lang, type Params } from '../game/i18n';
import { botNameIn, localizeBots, localizeDefaultNames } from '../game/botNames';

// Idioma de la interfaz. Se recuerda en este navegador; la primera vez se elige según los
// idiomas preferidos del navegador (si ninguno es de los nuestros, inglés).

const KEY = 'hotel.lang';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch { /* sin almacenamiento */ }
  // El primero de los idiomas preferidos del navegador (que suele seguir al del sistema)
  // que tengamos; si ninguno, inglés.
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const p of prefs) {
    const l = p?.slice(0, 2).toLowerCase();
    if (isLang(l)) return l;
  }
  return 'en';
}

let lang: Lang = initial();
const subs = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const getLang = () => lang;
export { LANGS };

export function setLang(l: Lang) {
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* sin almacenamiento */ }
  document.documentElement.lang = l;
  subs.forEach((f) => f());
}

/** Idioma actual; el componente se vuelve a pintar al cambiarlo. */
export function useLang(): Lang {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getLang);
}

/**
 * Texto en el idioma actual: tr('Tirar el dado', 'Roll the die'). Con datos, una plantilla:
 * tr('Te faltan {price}', "You're {price} short", { price: fmt(n) }). Los demás idiomas
 * salen de su tabla (src/game/locales), buscando por el español.
 */
export const tr = (es: string, en: string, params?: Params) => {
  const t = translate(es, en, lang);
  return params ? fill(t, params, lang) : t;
};

/** Mensaje del motor o del servidor (lleva todos los idiomas) en el idioma actual. */
// (con los nombres de los robots en el idioma actual)
export const L = (text: string) => localizeDefaultNames(localizeBots(pickLang(text, lang), lang), lang);

/** Nombre de un jugador para mostrarlo: los robots y los «Jugador 2», en el idioma actual. */
export const botName = (name: string) => localizeDefaultNames(botNameIn(name, lang), lang);

/** Dinero con el formato del idioma: $1.800 / $1,800 / $1 800. */
export const fmtMoney = (n: number) => moneyIn(n, lang);
