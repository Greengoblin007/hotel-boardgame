// Estrategia de los jugadores IA (la misma en local y en el servidor online), en tres
// niveles de dificultad.
//
// El nivel difícil sigue lo que recomiendan los jugadores veteranos de Hotel:
//  - Hay hoteles que interesa comprar y otros que no. El Boomerang es, de largo, el más
//    rentable (barato, se completa enseguida y cobra bien): «quien compra el Boomerang gana».
//    President, Royal y Waikiki deciden la partida cuando hay dinero para levantarlos;
//    L'Etoile es buena alternativa. Taj Mahal, Fujiyama y Safari rinden poco.
//    (Tabla de rentabilidad de Miguel de Frutos Pachón en hotelboardgame.com/the-game/strategy
//    y opiniones de jugadores en La BSK y Forocoches.)
//  - Un hotel que comparte casillas con el de un rival sirve para bloquearle las entradas
//    (Fujiyama contra Boomerang, Royal contra President y Waikiki).
//  - La compra forzosa a mitad de precio de un solar ajeno sin edificar casi siempre compensa,
//    así que conviene levantar enseguida el edificio principal de lo que se compra.
//  - Antes de pedir permiso de obra hay que poder pagar el doble (cara «2» del dado) y lo que
//    puedan costar las estancias de los rivales.
//  - Las entradas, en las casillas por donde más van a pasar los rivales y, si se puede, en
//    las compartidas, que así ya no podrá usarlas el otro hotel.

import { SPACES, entranceSpaces, nextSpace } from './board';
import {
  BID_STEP, buildCost, freeEntranceSpaces, isComplete, landPrice, nightlyRate, ownedHotels,
  type Action, type AiLevel, type GameState,
} from './engine';
import { HOTEL_IDS, HOTELS, type HotelId } from './hotels';
import { choosePayment, exact } from './wallet';

export type { AiLevel } from './engine';
export const AI_LEVELS: AiLevel[] = ['easy', 'normal', 'hard'];

/** Nivel de una IA (las partidas guardadas antes usaban «prudente / normal / agresiva»). */
export function levelOf(ai: string | undefined): AiLevel {
  if (ai === 'easy' || ai === 'hard') return ai;
  if (ai === 'aggressive') return 'hard';
  if (ai === 'cautious') return 'easy';
  return 'normal';
}

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/**
 * Interés de cada hotel para un jugador experto (0..10), según la tabla de rentabilidad y
 * la opinión de los jugadores. `rich`: lo que sube cuando hay mucho dinero (los caros solo
 * compensan si se pueden construir enteros).
 */
const PRIORITY: Record<HotelId, { base: number; rich: number }> = {
  boomerang: { base: 10, rich: 0 },
  president: { base: 7, rich: 2 },
  royal: { base: 7, rich: 1 },
  waikiki: { base: 5.5, rich: 2 },
  etoile: { base: 6, rich: 1 },
  safari: { base: 4, rich: 0 },
  fujiyama: { base: 3.5, rich: 0 },
  tajmahal: { base: 2, rich: 0 },
};

/** Hoteles que comparten casillas de entrada (uno puede bloquear al otro). */
const RIVALS: Record<HotelId, HotelId[]> = Object.fromEntries(HOTEL_IDS.map((h) => {
  const mine = new Set(entranceSpaces(h));
  return [h, HOTEL_IDS.filter((o) => o !== h && entranceSpaces(o).some((s) => mine.has(s)))];
})) as Record<HotelId, HotelId[]>;

/** Cómo juega cada nivel. */
const STYLE: Record<AiLevel, {
  /** Dinero que intenta no gastar (para poder pagar estancias). */
  reserve: number;
  /** Colchón al pedir permisos (2 = poder pagar aunque salga el «2»). */
  buildMargin: number;
  /** Hasta qué parte de lo que vale un hotel puja en una subasta. */
  bidRatio: number;
  /** Elige hoteles con criterio (si no, se deja llevar por lo que cobran por noche). */
  priorities: boolean;
  /** Tiene en cuenta lo que le pueden cobrar los rivales al decidir cuánto gastar. */
  dangerAware: boolean;
  /** Pone las entradas con cabeza: donde pasan los rivales y bloqueando casillas compartidas. */
  smartEntrances: boolean;
  /** Probabilidad de dejar pasar una buena ocasión (despistes del nivel fácil). */
  slip: number;
  /** Edificios que pide como mucho de una vez. */
  maxBuild: number;
}> = {
  easy: { reserve: 2500, buildMargin: 1, bidRatio: 0.5, priorities: false, dangerAware: false, smartEntrances: false, slip: 0.35, maxBuild: 1 },
  normal: { reserve: 1500, buildMargin: 1.5, bidRatio: 0.75, priorities: true, dangerAware: false, smartEntrances: false, slip: 0.1, maxBuild: 6 },
  hard: { reserve: 1000, buildMargin: 2, bidRatio: 0.95, priorities: true, dangerAware: true, smartEntrances: true, slip: 0, maxBuild: 6 },
};

/** Lo transitada que es una casilla para los rivales: cuántos la tienen a su alcance (1..6). */
function traffic(G: GameState, me: number, space: number): number {
  let n = 0;
  for (const p of G.players) {
    if (p.id === me || p.out) continue;
    let pos = p.pos;
    for (let k = 1; k <= 6; k++) { pos = nextSpace(pos); if (pos === space) { n++; break; } }
  }
  return n;
}

/** Lo que vale un hotel (terreno + edificios + zona), para pujar y para elegir qué vender. */
function worth(G: GameState, h: HotelId): number {
  const def = HOTELS[h];
  const st = G.hotels[h];
  return def.land + buildCost(h, 0, st.built) + (st.facilities ? def.facilities : 0);
}

/** Lo peor que le pueden cobrar ahora los rivales en una estancia (media de 3,5 noches). */
function exposure(G: GameState, me: number): number {
  let worst = 0;
  for (const h of HOTEL_IDS) {
    const owner = G.hotels[h].owner;
    if (owner === null || owner === me || !G.entrances.includes(h)) continue;
    worst = Math.max(worst, nightlyRate(G, h));
  }
  return worst * 3.5;
}

export function decide(G: GameState, me: number): Action {
  const p = G.phase;
  const player = G.players[me];
  const level = levelOf(player.ai);
  const style = STYLE[level];
  const cash = player.cash;
  const space = SPACES[player.pos];
  const mine = ownedHotels(G, me);
  // Colchón: el difícil guarda, además, para la estancia más cara que le pueden cobrar.
  const RESERVE = style.dangerAware ? Math.max(style.reserve, Math.min(exposure(G, me), 6000)) : style.reserve;
  const slips = () => Math.random() < style.slip;

  /** Interés de un hotel para este jugador. */
  const score = (h: HotelId): number => {
    if (!style.priorities) return HOTELS[h].facilitiesNightly / 100; // el fácil va a lo vistoso
    const pr = PRIORITY[h];
    let s = pr.base + (cash > 15000 ? pr.rich : 0);
    if (level === 'hard') {
      // Bloquear: vale más si comparte casillas con un hotel bueno de un rival.
      const blocks = RIVALS[h].some((o) => G.hotels[o].owner !== null && G.hotels[o].owner !== me && PRIORITY[o].base >= 6);
      if (blocks) s += 2;
      // Lo que ya tiene a medias interesa terminarlo.
      if (G.hotels[h].owner === me && G.hotels[h].built > 0) s += 1;
    }
    return s;
  };

  /** Hueco para una entrada. */
  const spot = (hotel: HotelId, spaces: number[]) => {
    if (!style.smartEntrances) return pick(spaces);
    const value = (s: number) => {
      let v = traffic(G, me, s) * 2;
      // Casilla compartida con el terreno de otro: al ocuparla, ese hotel ya no puede usarla.
      const other = SPACES[s].inner === hotel ? SPACES[s].outer : SPACES[s].inner;
      if (other && RIVALS[hotel].includes(other)) v += G.hotels[other].owner !== null && G.hotels[other].owner !== me ? 3 : 1;
      return v + Math.random() * 0.5;
    };
    return [...spaces].sort((a, b) => value(b) - value(a))[0];
  };

  // Paga «a mano», como una persona: elige los billetes (los que propone el juego) y los
  // manda con la jugada, y en las tiradas que cuestan dinero espera a la fase de pago. Así
  // los demás ven a su puntero entregarlos uno a uno.
  const notes = (amount: number) => choosePayment(G.players[me].notes, amount);

  switch (p.t) {
    case 'order':
    case 'roll': return { type: 'roll' };
    case 'stay': return { type: 'rollNights', holdPay: true };
    case 'pay': return { type: 'pay', notes: notes(p.debt.amount) };
    // (El cambio, justo: el que dé el juego con sus billetes.)
    case 'change': return { type: 'giveChange', notes: exact(G.players[me].notes, p.amount) ?? undefined };

    case 'townHall': {
      // Primero las entradas de los hoteles que más cobran.
      const hotels = style.priorities ? [...p.hotels].sort((a, b) => nightlyRate(G, b) - nightlyRate(G, a)) : p.hotels;
      for (const h of hotels) {
        const spaces = freeEntranceSpaces(G, h);
        if (spaces.length && cash - HOTELS[h].entrance >= RESERVE && !slips()) {
          return { type: 'placeEntrance', hotel: h, space: spot(h, spaces), notes: notes(HOTELS[h].entrance) };
        }
      }
      return { type: 'skip' };
    }

    case 'debt': {
      // Vende el que menos le interesa (a igualdad, el que menos vale).
      const sell = [...mine].sort((a, b) => (style.priorities ? score(a) - score(b) : 0) || worth(G, a) - worth(G, b))[0];
      return { type: 'auction', hotel: sell };
    }

    case 'auction': {
      const value = worth(G, p.hotel);
      // El difícil paga más por los hoteles que le interesan y poco por los malos.
      const ratio = level === 'hard' ? Math.min(1.1, 0.45 + score(p.hotel) * 0.06) : style.bidRatio;
      const next = p.bid + BID_STEP * pick([1, 2, 4]);
      if (next <= value * ratio && cash - next >= RESERVE / 2 && !slips()) return { type: 'bid', amount: next };
      return { type: 'pass' };
    }

    case 'action': {
      if (!p.done) {
        if (space.kind === 'buy') {
          const options = [space.inner, space.outer]
            .filter((h): h is HotelId => !!h)
            .map((h) => ({ h, price: landPrice(G, me, h) }))
            .filter((o): o is { h: HotelId; price: number } => o.price !== null && cash - o.price >= RESERVE)
            .filter((o) => {
              if (!style.priorities) return true;
              const forced = G.hotels[o.h].owner !== null;
              // Compra forzosa a mitad de precio: casi siempre compensa (y le quita el solar al rival).
              if (forced) return level === 'hard' || score(o.h) >= 5;
              // Los hoteles que rinden poco no interesan, salvo que sobre el dinero.
              return score(o.h) >= (level === 'hard' ? 5 : 3.5) || cash - o.price > 16000;
            })
            .sort((a, b) => score(b.h) - score(a.h));
          if (options.length && !slips()) return { type: 'buyLand', hotel: options[0].h, notes: notes(options[0].price) };
        }
        if (space.kind === 'build') {
          const open = mine
            .filter((h) => G.hotels[h].boughtTurn !== G.turn && !isComplete(G, h))
            // El difícil levanta antes los solares vacíos (si no, se los compran a la mitad).
            .sort((a, b) => (level === 'hard' ? Number(G.hotels[a].built > 0) - Number(G.hotels[b].built > 0) : 0) || score(b) - score(a));
          for (const h of open) {
            const built = G.hotels[h].built;
            const left = Math.min(HOTELS[h].buildings.length - built, style.maxBuild);
            // Tantos edificios como pueda pagar (con margen por si sale el «2»).
            let n = 0;
            while (n < left && cash - buildCost(h, built, n + 1) * style.buildMargin >= RESERVE) n++;
            if (n > 0 && !slips()) return { type: 'requestBuild', hotel: h, count: n, holdPay: true };
          }
        }
        if (space.kind === 'freeBuild') {
          const options = mine
            .filter((h) => G.hotels[h].boughtTurn !== G.turn && (!isComplete(G, h) || !G.hotels[h].facilities))
            // Gratis, lo más caro que haya pendiente en el hotel que más interese.
            .sort((a, b) => score(b) - score(a));
          if (options.length) return { type: 'freeBuild', hotel: options[0] };
        }
        if (space.kind === 'freeEntrance') {
          const options = mine.filter((x) => G.hotels[x].built > 0 && freeEntranceSpaces(G, x).length)
            .sort((a, b) => (style.priorities ? nightlyRate(G, b) - nightlyRate(G, a) : 0));
          if (options.length) return { type: 'placeEntrance', hotel: options[0], space: spot(options[0], freeEntranceSpaces(G, options[0])) };
        }
      }
      // Zona recreativa: sube mucho el precio por noche (el difícil la compra en cuanto puede).
      const facilityReserve = level === 'hard' ? RESERVE : level === 'normal' ? RESERVE * 2 : RESERVE * 3;
      for (const h of [...mine].sort((a, b) => score(b) - score(a))) {
        if (isComplete(G, h) && !G.hotels[h].facilities && cash - HOTELS[h].facilities >= facilityReserve && !slips()) {
          return { type: 'buyFacilities', hotel: h, notes: notes(HOTELS[h].facilities) };
        }
      }
      return { type: 'endTurn' };
    }

    default:
      return { type: 'endTurn' };
  }
}
