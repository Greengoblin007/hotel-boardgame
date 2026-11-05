import type { Lang } from './i18n';

// Nombres de robot de las IA, en cada idioma (el mismo orden en todos: al cambiar de
// idioma, cada robot pasa a su equivalente). Ninguno contiene a otro (ni de otro idioma):
// se sustituyen como texto en el registro y el chat.
export const BOT_NAMES: Record<Lang, readonly string[]> = {
  es: ['Robotina', 'Tuercas', 'Chispa', 'Bujía', 'Tornillo', 'Pistón', 'Voltio', 'Manivela', 'Engranaje', 'Cacharro'],
  en: ['Botty', 'Bolts', 'Sparky', 'Plugs', 'Screwy', 'Pistons', 'Zapper', 'Cranky', 'Gizmo', 'Rusty'],
  fr: ['Robotine', 'Boulonne', 'Étincelle', 'Bougie', 'Vissou', 'Bielle', 'Voltine', 'Manivelle', 'Engrenage', 'Ferraille'],
  de: ['Robotta', 'Schräubchen', 'Funkel', 'Zündi', 'Bolzen', 'Kolben', 'Ampere', 'Kurbel', 'Zahnrad', 'Blechle'],
  it: ['Robottina', 'Bulloni', 'Scintilla', 'Candelotto', 'Vitino', 'Pistone', 'Voltino', 'Manovella', 'Ingranaggio', 'Ferrovecchio'],
  pt: ['Robotinha', 'Parafuso', 'Faísca', 'Velinha', 'Porquinha', 'Pistão', 'Voltinho', 'Manivelinha', 'Catraca', 'Ferrugem'],
};

/** Un nombre de robot al azar entre los que nadie usa (o null si están todos cogidos). */
export function randomBotName(lang: BotLang, used: readonly string[]): string | null {
  const free = (BOT_NAMES[lang] ?? BOT_NAMES.es).filter((n) => !used.includes(n));
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}

export type BotLang = Lang;

/** ¿Es un nombre de robot (en cualquier idioma)? */
export const isBotName = (n: string) => Object.values(BOT_NAMES).some((l) => (l as readonly string[]).includes(n));

/**
 * ¿Choca el nombre de una persona con el de una IA? Si lo es o lo contiene (sin mirar
 * mayúsculas): se confundiría con ella y, además, el registro y el chat cambian los nombres de
 * robot al cambiar de idioma («Chispazo» saldría «Sparkyzo»).
 */
export const clashesWithBot = (name: string) => {
  const n = name.trim().toLowerCase();
  return !!n && Object.values(BOT_NAMES).some((l) => l.some((b) => n.includes(b.toLowerCase())));
};

/** «Jugador 2» en cada idioma (el nombre por defecto de las personas). */
export const PLAYER_WORD: Record<Lang, string> = { es: 'Jugador', en: 'Player', fr: 'Joueur', de: 'Spieler', it: 'Giocatore', pt: 'Jogador' };
const DEFAULT_NAME = new RegExp(`\\b(?:${Object.values(PLAYER_WORD).join('|')}) (\\d)\\b`, 'g');
/** Los nombres por defecto («Jugador 2», «Player 2»…) de un texto, en `lang`. */
export const localizeDefaultNames = (text: string, lang: Lang) => text.replace(DEFAULT_NAME, (_, n: string) => `${PLAYER_WORD[lang]} ${n}`);

/** Cambia en un texto los nombres de robot de otros idiomas por los de `lang`
 *  (registro y chat: se escribieron con el nombre que tenía el robot al crearse). */
export const localizeBots = (text: string, lang: BotLang) => {
  for (const [l, names] of Object.entries(BOT_NAMES)) {
    if (l === lang) continue;
    names.forEach((n, i) => { if (text.includes(n)) text = text.split(n).join(BOT_NAMES[lang][i]); });
  }
  return text;
};

/** El mismo robot en el otro idioma (o el nombre tal cual si no es de robot). */
export const botNameIn = (n: string, lang: BotLang) => {
  for (const l of Object.values(BOT_NAMES)) {
    const i = (l as readonly string[]).indexOf(n);
    if (i >= 0) return BOT_NAMES[lang][i];
  }
  return n;
};
