// Ritmo del juego: todo lo que se anima o espera sale de aquí.

import { useSyncExternalStore } from 'react';

// --- Velocidad de las animaciones: lenta, normal o rápida (se guarda en este navegador) ---
export type Speed = 'slow' | 'normal' | 'fast';
const SPEED_KEY = 'hotel.speed';
/** Cuánto duran las animaciones respecto a lo normal. */
const FACTOR: Record<Speed, number> = { slow: 1.4, normal: 1, fast: 0.6 };
let speed: Speed = (() => {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(SPEED_KEY) : null;
    return v === 'slow' || v === 'fast' ? v : 'normal';
  } catch { return 'normal'; }
})();
/** El factor de la velocidad elegida (en el servidor, siempre 1). */
export const speedK = () => FACTOR[speed];

/** Lo que tarda el dado 3D en caer (el coche espera a que termine). */
export let DICE_MS = 1500;
/** Tiempo por casilla al mover el coche. */
export let HOP_MS = 520;
/** Respiro tras aterrizar el coche o caer el dado, antes de mostrar los botones. */
export let SETTLE_MS = 450;
/** Lo que «piensa» la IA antes de cada jugada (mínimo y margen al azar); luego su puntero
 *  fantasma hace la jugada a la vista (ghostPlan), y eso también cuenta como pensar. */
export let BOT_THINK_MS = 800;
export let BOT_THINK_JITTER_MS = 700;

function applySpeed() {
  const k = speedK();
  DICE_MS = Math.round(1500 * k);
  HOP_MS = Math.round(520 * k);
  SETTLE_MS = Math.round(450 * k);
  BOT_THINK_MS = Math.round(800 * k);
  BOT_THINK_JITTER_MS = Math.round(700 * k);
}
applySpeed();

const speedSubs = new Set<() => void>();
export function setSpeed(s: Speed) {
  speed = s;
  try { localStorage.setItem(SPEED_KEY, s); } catch { /* sin almacenamiento */ }
  applySpeed();
  speedSubs.forEach((f) => f());
}
export const useSpeed = () => useSyncExternalStore((f) => { speedSubs.add(f); return () => { speedSubs.delete(f); }; }, () => speed, () => speed);

/**
 * Lo que tarda en caer el dado de la tirada que llega ahora: el normal o, si acabas de
 * lanzarlo con fuerza con un gesto, algo más (rueda más y tarda más en asentarse). El
 * coche, el resultado y los sonidos esperan esto. (Solo un rato tras tu lanzamiento: las
 * tiradas de los demás, y la tuya tocando el dado, tardan lo de siempre.)
 */
let throwExtra = 0;
let throwUntil = 0;
export function setThrowExtra(ms: number) { throwExtra = ms; throwUntil = performance.now() + 3000; }
export const diceMs = () => DICE_MS + (typeof performance !== 'undefined' && performance.now() < throwUntil ? throwExtra : 0);
