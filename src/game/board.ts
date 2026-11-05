import type { HotelId } from './hotels';
import slotsJson from './entrances.json';
import layoutJson from './layout.json';

// Casillas del recorrido sobre el tablero (coordenadas de una imagen de 1254 x 1254 px;
// public/board.webp es el doble, sale de whole.xcf).
// 0 es el aparcamiento de salida (fuera del circuito); el circuito es la flecha (31) y
// 1..30, recorrido en el sentido de la flecha (hacia arriba por la izquierda).

export type SpaceKind = 'start' | 'arrow' | 'buy' | 'build' | 'freeEntrance' | 'freeBuild';

export interface Space {
  index: number;
  kind: SpaceKind;
  x: number;
  y: number;
  /** Terreno al lado interior del circuito (a la derecha según la marcha). */
  inner: HotelId | null;
  /** Terreno al lado exterior. */
  outer: HotelId | null;
}

export const BOARD_PX = 1254;

type Row = [SpaceKind, number, number, HotelId | null, HotelId | null];

const ROWS: Row[] = [
  ['start', 32, 680, null, null],
  ['build', 60, 440, 'fujiyama', 'boomerang'],
  ['buy', 105, 330, 'fujiyama', 'boomerang'],
  ['build', 175, 255, 'fujiyama', 'boomerang'],
  ['buy', 270, 215, 'fujiyama', 'boomerang'],
  ['build', 380, 220, 'fujiyama', 'boomerang'],
  ['freeEntrance', 478, 265, 'fujiyama', null],
  // --- línea del Banco ---
  ['build', 570, 350, null, null],
  ['buy', 665, 375, 'etoile', 'president'],
  ['buy', 760, 350, 'etoile', 'president'],
  ['freeBuild', 855, 305, 'royal', 'president'],
  ['buy', 965, 300, 'royal', 'president'],
  ['build', 1055, 350, 'royal', 'president'],
  ['buy', 1120, 430, 'royal', 'president'],
  ['build', 1160, 520, 'royal', 'president'],
  ['buy', 1175, 605, 'royal', 'president'],
  ['build', 1160, 705, 'royal', 'waikiki'],
  ['buy', 1120, 785, 'royal', 'waikiki'],
  ['freeEntrance', 1060, 865, 'royal', 'waikiki'],
  ['build', 955, 885, 'royal', 'waikiki'],
  ['buy', 860, 875, 'royal', 'waikiki'],
  ['buy', 760, 860, 'etoile', 'tajmahal'],
  ['build', 665, 890, 'etoile', 'tajmahal'],
  ['buy', 615, 975, 'etoile', 'tajmahal'],
  ['freeBuild', 575, 1085, null, 'tajmahal'],
  ['build', 470, 1125, null, 'tajmahal'],
  // --- línea del Ayuntamiento ---
  ['build', 355, 1100, null, 'safari'],
  ['build', 285, 1020, null, 'safari'],
  ['buy', 280, 920, 'etoile', 'safari'],
  ['freeEntrance', 280, 825, 'etoile', 'safari'],
  ['build', 280, 720, 'etoile', 'safari'],
  // 31: la casilla de la flecha roja, la primera del circuito (sale del aparcamiento
  // y se vuelve a pasar entre la 30 y la 1). No tiene acción ni terrenos al lado.
  ['arrow', 118, 588, null, null],
];

// Un lado sin rectángulo negro (tramo gris del circuito) no linda con ningún terreno:
// ahí no se compra terreno ni se pone entrada.
const SLOT_SIDES = slotsJson as unknown as Record<string, { inner?: unknown; outer?: unknown }>;

export const SPACES: Space[] = ROWS.map(([kind, x, y, inner, outer], index) => ({
  index, kind, x, y,
  inner: SLOT_SIDES[String(index)]?.inner ? inner : null,
  outer: SLOT_SIDES[String(index)]?.outer ? outer : null,
}));

export const LAP = SPACES.length - 1; // 31 casillas en el circuito (1..30 y la flecha)

/** Al pasar de la casilla 6 a la 7 se cobra en el Banco. */
export const BANK_AFTER = 6;
/** Al pasar de la 25 a la 26 se pueden comprar entradas en el Ayuntamiento. */
export const TOWN_HALL_AFTER = 25;


/** Casilla de la flecha: la primera al salir del aparcamiento. */
export const ARROW = 31;

/**
 * El número de casilla que se enseña: la flecha (la Salida) es la primera del circuito y se
 * llama 0; las demás, del 1 al 30. (Por dentro sigue siendo la 31: así no cambian las partidas
 * guardadas, las entradas ni el dibujo.)
 */
export const spaceNumber = (i: number) => (i === ARROW ? 0 : i);

/** Orden del circuito: aparcamiento → flecha → 1 → … → 30 → flecha → 1 … */
export const nextSpace = (i: number) => (i === 0 || i === 30 ? ARROW : i === ARROW ? 1 : i + 1);
export const prevSpace = (i: number) => (i === 1 ? ARROW : i === ARROW ? 30 : i - 1);

/** Hueco de entrada: el rectángulo negro de un lado de la casilla (scripts/entrance_slots.py). */
export interface EntranceSlot { x: number; y: number; len: number; thick: number; angle: number; poly: [number, number][] }
export const ENTRANCE_SLOTS = slotsJson as unknown as Record<string, { inner?: EntranceSlot; outer?: EntranceSlot }>;

/** Rectángulo negro de la casilla que da al terreno de `hotel`, si lo hay. */
export function entranceSlot(space: number, hotel: HotelId): EntranceSlot | null {
  const s = SPACES[space];
  const slots = ENTRANCE_SLOTS[String(space)] ?? {};
  if (s.inner === hotel) return slots.inner ?? null;
  if (s.outer === hotel) return slots.outer ?? null;
  return null;
}

/**
 * Casillas donde el hotel puede tener entrada: las que lindan con su terreno y tienen
 * rectángulo negro en ese lado (en los tramos grises del circuito no se pone entrada).
 */
export const entranceSpaces = (hotel: HotelId) =>
  SPACES.filter((s) => entranceSlot(s.index, hotel) !== null).map((s) => s.index);

/** Vector normal unitario hacia el interior del circuito en la casilla i. */
export function innerNormal(i: number): { x: number; y: number } {
  const prev = SPACES[prevSpace(i)];
  const next = SPACES[nextSpace(i)];
  const tx = next.x - prev.x;
  const ty = next.y - prev.y;
  const len = Math.hypot(tx, ty) || 1;
  return { x: -ty / len, y: tx / len };
}

// Dónde se dibujan edificios, zonas recreativas, Banco y Ayuntamiento.
// Se edita con el editor de posiciones (abre la app con ?editor).

/** Caja en px del tablero: esquina superior izquierda y ancho; `img` si ya hay dibujo. */
/** `z`: orden de pintado (la base del edificio en el tablero): los de delante tapan a los de detrás. */
export interface Box { x: number; y: number; w: number; img?: string; z?: number }
export interface PlotLayout {
  buildings: Box[];
  facilities: Box;
}
export interface Layout {
  hotels: Record<HotelId, PlotLayout>;
}

export const LAYOUT = layoutJson as Layout;
