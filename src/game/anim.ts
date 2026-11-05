// Lo que tarda en verse una jugada en pantalla (dado y coche): las IA esperan a que
// termine antes de jugar, en local y en el servidor.

import { DICE_MS, HOP_MS, SETTLE_MS } from '../ui/timing';
import { nextSpace } from './board';
import type { GameState } from './engine';
import { ghostMs } from './ghostPlan';

export function animationMs(prev: GameState, next: GameState): number {
  // Antes, el puntero fantasma del rival hace la jugada (los demás la ven hacer).
  return ghostMs(prev, next) + diceCarMs(prev, next);
}

function diceCarMs(prev: GameState, next: GameState): number {
  if (next.rollSeq === prev.rollSeq) return 0;
  if (next.lastRoll?.kind !== 'move') return DICE_MS + 100 + SETTLE_MS;
  const who = next.lastRoll.by;
  let pos = prev.players[who].pos;
  let hops = 0;
  while (pos !== next.players[who].pos && hops < 40) { pos = nextSpace(pos); hops++; }
  return DICE_MS + hops * HOP_MS + SETTLE_MS;
}
