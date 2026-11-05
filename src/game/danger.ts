// Lo que le espera al jugador en su próxima tirada: las 6 casillas a su alcance y las
// entradas rivales entre ellas (con lo que puede costar alojarse: de 1 a 6 noches).

import { landingSpace, nightlyRate, type GameState } from './engine';
import type { HotelId } from './hotels';

export interface Risk {
  /** Cuánto hay que sacar en el dado para caer ahí. */
  steps: number;
  space: number;
  hotel: HotelId;
  owner: number;
  min: number;
  max: number;
}

export function risksAhead(G: GameState, player: number): { spaces: number[]; risks: Risk[] } {
  const spaces: number[] = [];
  const risks: Risk[] = [];
  for (let steps = 1; steps <= 6; steps++) {
    // Donde se cae de verdad: si la casilla está ocupada, el coche sigue a la siguiente libre.
    const pos = landingSpace(G, player, steps);
    spaces.push(pos);
    const hotel = G.entrances[pos];
    if (!hotel || risks.some((r) => r.space === pos)) continue;
    const owner = G.hotels[hotel].owner;
    const rate = nightlyRate(G, hotel);
    // Igual que al caer: solo cobra el hotel de otro que ya tenga edificio.
    if (owner === null || owner === player || rate === 0) continue;
    risks.push({ steps, space: pos, hotel, owner, min: rate, max: rate * 6 });
  }
  return { spaces, risks };
}
