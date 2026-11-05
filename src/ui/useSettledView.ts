import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../game/engine';
import { SETTLE_MS, diceMs } from './timing';
import { isNextAction } from './useGameSounds';

/**
 * Tras una tirada, la interfaz no se adelanta a lo que se ve: mientras el dado rueda y
 * el coche avanza, se sigue mostrando el estado anterior (dinero, edificios, registro…)
 * y no hay botones. El dado y los coches sí se animan con el estado nuevo.
 *
 * Devuelve `view` (lo que hay que pintar) y `settling` (true mientras dura la animación).
 * `carMoving` lo informa el tablero.
 */
export function useSettledView(state: GameState, carMoving: boolean) {
  const prev = useRef<GameState | null>(null);
  const [held, setHeld] = useState<GameState | null>(null);
  const [diceRolling, setDiceRolling] = useState(false);
  const diceTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(diceTimer.current), []);

  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (!p || !isNextAction(p, state) || state.rollSeq === p.rollSeq) return;
    // Nueva tirada: congelar lo anterior hasta que caiga el dado (y aterrice el coche).
    setHeld((h) => h ?? p);
    setDiceRolling(true);
    clearTimeout(diceTimer.current);
    diceTimer.current = setTimeout(() => setDiceRolling(false), diceMs() + 100 + SETTLE_MS);
  }, [state]);

  // En el mismo render en que llega la tirada (antes de que corran los efectos) ya hay
  // que congelar: si no, el estado nuevo asomaría un fotograma.
  const p = prev.current;
  const freshRoll = !!p && p !== state && isNextAction(p, state) && state.rollSeq !== p.rollSeq;
  const frozen = held ?? (freshRoll ? p : null);
  const settling = diceRolling || carMoving || freshRoll;
  useEffect(() => {
    if (!settling) setHeld(null);
  }, [settling]);

  // Acabada la animación, el estado nuevo tal cual, desde el primer pintado. (Lo congelado se
  // borra en un efecto, un pintado después: hasta entonces salía una mezcla, con el número de
  // jugada nuevo y la fase vieja, y quien comparaba jugadas se perdía lo que había pasado:
  // p. ej. «¡A COBRAR!» al caer un rival en tu hotel.)
  if (!frozen || !settling) return { view: state, settling };
  const base = frozen;
  const view: GameState = {
    ...base,
    // Posiciones, dados y efectos ya son los nuevos: es lo que se está animando.
    players: base.players.map((q, i) => ({ ...q, pos: state.players[i].pos })),
    lastRoll: state.lastRoll,
    rollSeq: state.rollSeq,
    fx: state.fx,
    fxSeq: state.fxSeq,
  };
  return { view, settling };
}
