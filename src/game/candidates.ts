// Acciones posibles en un estado (para pruebas de estrés y ayudas de la interfaz).

import { SPACES } from './board';
import {
  BID_STEP, actorToMove, apply, freeEntranceSpaces, isComplete, landPrice, ownedHotels,
  type Action, type GameState,
} from './engine';
import { HOTELS } from './hotels';

export function candidateActions(G: GameState): Action[] {
  const actor = actorToMove(G);
  if (actor === null) return [];
  const p = G.phase;
  const me = G.players[actor];
  const space = SPACES[me.pos];
  const out: Action[] = [];
  switch (p.t) {
    case 'order':
    case 'roll': out.push({ type: 'roll' }); break;
    case 'stay': out.push({ type: 'rollNights' }); break;
    case 'pay': out.push({ type: 'pay' }); break;
    case 'change': out.push({ type: 'giveChange' }); break;
    case 'townHall':
      out.push({ type: 'skip' });
      for (const hotel of p.hotels) {
        for (const s of freeEntranceSpaces(G, hotel)) out.push({ type: 'placeEntrance', hotel, space: s });
      }
      break;
    case 'debt':
      for (const hotel of ownedHotels(G, actor)) out.push({ type: 'auction', hotel });
      break;
    case 'auction':
      out.push({ type: 'pass' });
      for (const k of [1, 4, 20]) out.push({ type: 'bid', amount: p.bid + k * BID_STEP });
      break;
    case 'action': {
      out.push({ type: 'endTurn' });
      for (const hotel of ownedHotels(G, actor)) {
        if (isComplete(G, hotel) && !G.hotels[hotel].facilities) out.push({ type: 'buyFacilities', hotel });
      }
      if (p.done) break;
      if (space.kind === 'buy') {
        for (const hotel of [space.inner, space.outer]) {
          if (hotel && landPrice(G, actor, hotel) !== null) out.push({ type: 'buyLand', hotel });
        }
      }
      if (space.kind === 'build') {
        for (const hotel of ownedHotels(G, actor)) {
          const left = HOTELS[hotel].buildings.length - G.hotels[hotel].built;
          for (let c = 1; c <= left; c++) out.push({ type: 'requestBuild', hotel, count: c });
        }
      }
      if (space.kind === 'freeBuild') {
        for (const hotel of ownedHotels(G, actor)) out.push({ type: 'freeBuild', hotel });
      }
      if (space.kind === 'freeEntrance') {
        for (const hotel of ownedHotels(G, actor)) {
          for (const s of freeEntranceSpaces(G, hotel)) out.push({ type: 'placeEntrance', hotel, space: s });
        }
      }
      break;
    }
  }
  // Solo las que el motor acepta (con un RNG cualquiera).
  return out.filter((a) => apply(G, actor, a, () => 0.5).ok);
}
