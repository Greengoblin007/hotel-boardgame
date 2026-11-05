import { useEffect, useRef } from 'react';
import type { Fx, GameState } from '../game/engine';
import { sfx } from './sound';
import { nextSpace } from '../game/board';
import { RUIN_GAP_MS } from './TurnStamp';
import { HOP_MS, diceMs } from './timing';

type Later = (f: () => void, ms: number) => void;

const PLAY: Record<Fx['t'], (later: Later, at: number) => void> = {
  bank: (l, at) => l(sfx.coins, at), pay: (l, at) => l(sfx.cash, at), buy: (l, at) => l(sfx.cash, at),
  build: (l, at) => l(sfx.build, at), free: (l, at) => { l(sfx.free, at); l(sfx.build, at + 350); },
  denied: (l, at) => l(sfx.denied, at), entrance: (l, at) => l(sfx.entrance, at), gavel: (l, at) => l(sfx.gavel, at),
  bid: (l, at) => l(sfx.bid, at), demolish: (l, at) => l(sfx.demolish, at), debt: (l, at) => l(sfx.debt, at),
  bankrupt: (l, at) => l(sfx.bankrupt, at), win: (l, at) => l(sfx.win, at),
  money: () => {}, // los billetes que vuelan ya tienen sonido propio (el del pago)
};

/** ¿Es `state` justo la acción siguiente a `prev`? (si no, es un salto: cargar, reconectar…) */
export const isNextAction = (prev: GameState | null, state: GameState) =>
  !!prev && (state.fxSeq ?? 0) === (prev.fxSeq ?? 0) + 1;

/** Suena lo que ha pasado en la última acción (igual en local que online). */
export function useGameSounds(state: GameState) {
  const prev = useRef<GameState | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Al salir de la partida no debe quedar nada sonando.
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current = []; }, []);
  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (!p || !isNextAction(p, state)) return; // solo la acción recién hecha; los saltos, en silencio
    const later: Later = (f, ms) => { timers.current.push(setTimeout(f, ms)); };
    const rolled = state.rollSeq !== p.rollSeq;
    // (Si mueve el coche, el golpe del dado suena con el primer salto: BoardView.)
    if (rolled) sfx.dice(state.lastRoll?.kind !== 'move');
    // Lo que depende del dado suena cuando el dado cae.
    const dice = diceMs();
    const after = rolled ? dice + 100 : 0;
    // Si la partida acaba con una ruina, primero «¡ARRUINADO!» y luego la fanfarria.
    const ruined = (state.fx ?? []).some((e) => e.t === 'bankrupt');
    for (const e of state.fx ?? []) {
      if (e.t === 'win' && ruined) { PLAY.win(later, after + RUIN_GAP_MS); continue; }
      // Las monedas, cuando el coche cruza la línea del Banco (a mitad del salto k).
      const at = e.t === 'bank' ? dice + (e.step - 1) * HOP_MS + HOP_MS / 2 : after;
      PLAY[e.t](later, at);
    }
    // Te alojas en un hotel: suena el timbre de recepción al llegar el coche a la entrada.
    if (state.phase.t === 'stay' && p.phase.t !== 'stay') {
      const who = state.current;
      let pos = p.players[who].pos, hops = 0;
      while (pos !== state.players[who].pos && hops < 40) { pos = nextSpace(pos); hops++; }
      later(sfx.bell, (rolled ? dice : 0) + hops * HOP_MS + 250);
    }
    timers.current = timers.current.slice(-40);
  }, [state]);
}
