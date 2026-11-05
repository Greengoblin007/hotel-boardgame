import { useLayoutEffect, useRef } from 'react';
import type { GameState } from '../game/engine';
import { HOTEL_IDS } from '../game/hotels';
import { reducedMotion } from './motion';
import { isNextAction } from './useGameSounds';

const FLIGHT_MS = 1600;

/**
 * Cuando un hotel cambia de dueño entre dos jugadores (compra forzosa, subasta), su ficha vuela
 * de la tarjeta del anterior a la del nuevo, como los billetes (que van en sentido contrario):
 * se ve el intercambio. Las fichas se miden en cada pintado; al cambiar de dueño, la de origen
 * ya no está, así que se usa dónde estaba en el pintado anterior.
 */
export function HotelFlights({ state }: { state: GameState }) {
  const prev = useRef<GameState | null>(null);
  const rects = useRef(new Map<string, DOMRect>()); // «dueño:hotel» → dónde estaba su ficha
  const layer = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (p && isNextAction(p, state) && !reducedMotion()) {
      for (const h of HOTEL_IDS) {
        const from = p.hotels[h].owner, to = state.hotels[h].owner;
        if (from === null || to === null || from === to) continue;
        const src = rects.current.get(`${from}:${h}`);
        const dest = document.querySelector<HTMLElement>(`.player-card[data-player="${to}"] .hotel-tile[data-hotel="${h}"]`);
        if (src && dest && layer.current) fly(layer.current, src, dest);
      }
    }
    // Dónde está ahora cada ficha (para la próxima vez).
    rects.current.clear();
    document.querySelectorAll<HTMLElement>('.player-card[data-player] .hotel-tile[data-hotel]').forEach((el) => {
      const owner = el.closest<HTMLElement>('.player-card')!.dataset.player;
      rects.current.set(`${owner}:${el.dataset.hotel}`, el.getBoundingClientRect());
    });
  });

  return <div ref={layer} className="money-layer" aria-hidden />;
}

function fly(host: HTMLElement, src: DOMRect, dest: HTMLElement) {
  const b = dest.getBoundingClientRect();
  const el = dest.cloneNode(true) as HTMLElement;
  el.className = 'hotel-tile hotel-fly';
  el.style.width = `${b.width}px`;
  el.style.height = `${b.height}px`;
  host.appendChild(el);
  // La de destino no se ve hasta que llega la que vuela.
  dest.style.visibility = 'hidden';
  const a = { x: src.left + src.width / 2, y: src.top + src.height / 2 };
  const c = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  // Arco: se abre hacia el tablero (las fichas de los jugadores están en la misma columna).
  const mid = { x: Math.min(a.x, c.x) - 120, y: (a.y + c.y) / 2 };
  const at = (p: { x: number; y: number }, s: number, r: number) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${s}) rotate(${r}deg)`;
  const anim = el.animate(
    [
      { transform: at(a, 1, 0), opacity: 1 },
      { transform: at(a, 1.25, -6), opacity: 1, offset: 0.12 },
      { transform: at(mid, 1.6, 8), opacity: 1, offset: 0.55 },
      { transform: at(c, 1.1, 0), opacity: 1, offset: 0.9 },
      { transform: at(c, 1, 0), opacity: 1 },
    ],
    { duration: FLIGHT_MS, easing: 'cubic-bezier(0.35, 0, 0.25, 1)' },
  );
  const done = () => { el.remove(); dest.style.visibility = ''; };
  anim.onfinish = done;
  setTimeout(done, FLIGHT_MS + 500); // por si la animación no llega a correr
}
