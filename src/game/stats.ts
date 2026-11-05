// Patrimonio y resumen de una partida terminada (pantalla de victoria e historial).

import type { GameState } from './engine';
import { HOTEL_IDS, type HotelId } from './hotels';

export { netWorth } from './engine';

/** El hotel que más ha cobrado en estancias (o null si nadie ha cobrado). */
export function bestHotel(G: GameState): { hotel: HotelId; income: number } | null {
  const best = HOTEL_IDS.map((h) => ({ hotel: h, income: G.stats?.hotelIncome[h] ?? 0 })).sort((a, b) => b.income - a.income)[0];
  return best && best.income > 0 ? best : null;
}
