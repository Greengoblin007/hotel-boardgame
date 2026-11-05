// Puntero fantasma: los clics con los que se hace cada jugada en pantalla. Así los demás
// ven al rival (persona o IA) pulsar los mismos botones que pulsarían ellos.
// Puro (sin DOM): el servidor y la partida local lo usan para medir cuánto dura.

import { BID_STEP, type Action, type GameState } from './engine';
import { DENOMS, type Notes } from './wallet';
import { speedK } from '../ui/timing';

/** Un clic: el elemento con `data-ghost` (o el selector), y si hay que escribir algo en él. */
export interface GhostStep {
  target: string; type?: string;
  /** Clic corto (los billetes de la bandeja de pago): el puntero va y pulsa deprisa. */
  quick?: boolean;
}

/** Mueve el puntero, pulsa y espera un poco: lo que dura cada clic (más el final). */
export const GHOST_STEP_MS = 1500;
export const GHOST_TAIL_MS = 250;
/** Lo que dura un clic corto (`quick`). */
export const GHOST_QUICK_MS = 550;

const g = (name: string) => `[data-ghost="${name}"]`;

/** Billetes que se ven entregar uno a uno (si son más, los demás van de golpe al pagar). */
const MAX_NOTE_CLICKS = 8;

/**
 * Pago a mano: en la bandeja de billetes, un clic por billete entregado (de los grandes a
 * los pequeños) y el de PAGAR. Sin billetes elegidos (pagó el juego), nada.
 */
export function payClicks(notes: Notes | undefined): GhostStep[] {
  if (!notes) return [];
  const give = DENOMS.flatMap((d) => Array.from({ length: notes[d] ?? 0 }, () => ({ target: g(`give-${d}`), quick: true }))).slice(0, MAX_NOTE_CLICKS);
  return [...give, { target: g('pay') }];
}

/** Si el paso es de la bandeja de billetes (para abrirla en la pantalla de quien mira). */
export const isPayStep = (s: GhostStep) => s.target.startsWith('[data-ghost="give-') || s.target === g('pay');

/** Las pujas rápidas de la subasta (las mismas que muestra la ventana). */
export const QUICK_BIDS = [50, 200, 500];

export function ghostPlan(prev: GameState, action: Action): GhostStep[] {
  switch (action.type) {
    case 'roll':
    case 'rollNights':
      return [{ target: '.dice-panel .die3d-scene' }];
    case 'requestBuild': {
      // Elige el hotel, sube los edificios con «+» y pulsa el dado de permisos.
      const plus = Array.from({ length: Math.max(0, Math.min(action.count, 6) - 1) }, () => ({ target: g('plus') }));
      return [{ target: g(`hotel-${action.hotel}`) }, ...plus, { target: '.permit-die .die3d-scene' }];
    }
    case 'placeEntrance':
      return [{ target: g(`entrance-${action.hotel}`) }, { target: g(`slot-${action.space}`) }, ...payClicks(action.notes)];
    case 'buyLand': return [{ target: g(`buy-${action.hotel}`) }, ...payClicks(action.notes)];
    case 'freeBuild': return [{ target: g(`free-${action.hotel}`) }];
    case 'buyFacilities': return [{ target: g(`fac-${action.hotel}`) }, ...payClicks(action.notes)];
    case 'pay': return payClicks(action.notes);
    case 'giveChange': return payClicks(action.notes);
    case 'auction': return [{ target: g(`auction-${action.hotel}`) }];
    case 'skip': return [{ target: g('skip') }];
    case 'endTurn': return [{ target: g('end') }];
    case 'pass': return [{ target: g('pass') }];
    case 'bid': {
      const p = prev.phase;
      if (p.t === 'auction' && QUICK_BIDS.some((k) => p.bid + k === action.amount)) return [{ target: g(`bid-${action.amount}`) }];
      return [{ target: g('bid-input'), type: String(Math.round(action.amount / BID_STEP) * BID_STEP) }, { target: g('bid') }];
    }
    default:
      return [];
  }
}

/** Lo que tarda el puntero en hacer la jugada que llevó de `prev` a `next`. */
export function ghostMs(prev: GameState, next: GameState): number {
  if (!next.last || next.fxSeq !== prev.fxSeq + 1) return 0;
  const plan = ghostPlan(prev, next.last.action);
  if (!plan.length) return 0;
  return (plan.reduce((ms, s) => ms + (s.quick ? GHOST_QUICK_MS : GHOST_STEP_MS), 0) + GHOST_TAIL_MS) * speedK();
}
