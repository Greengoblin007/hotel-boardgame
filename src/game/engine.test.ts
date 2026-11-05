import { describe, expect, it } from 'vitest';
import { apply, freeEntranceSpaces, newGame, type Action, type BuildFace, type GameState } from './engine';
import { BANK_BONUS, STARTING_CASH } from './hotels';
import { STARTING_NOTES, breakdown, total } from './wallet';

/** RNG guionizado: cada valor es una cara del dado (1..6) o del dado de permisos. */
const FACE_INDEX: Record<BuildFace, number> = { green: 0, red: 3, H: 4, double: 5 };
function scripted(...values: (number | BuildFace)[]) {
  const q = [...values];
  return () => {
    const v = q.shift();
    if (v === undefined) throw new Error('RNG agotado');
    const idx = typeof v === 'number' ? v - 1 : FACE_INDEX[v];
    return (idx + 0.5) / 6;
  };
}

function act(G: GameState, actor: number, action: Action, ...rolls: (number | BuildFace)[]): GameState {
  const r = apply(G, actor, action, scripted(...rolls));
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const two = () => newGame(['Ana', 'Beto'], { order: false });

function setCash(G: GameState, p: number, amount: number) {
  G.players[p].notes = breakdown(amount);
  G.players[p].cash = amount;
}

describe('movimiento', () => {
  it('con un 1 desde el aparcamiento se cae en la casilla de la flecha', () => {
    const G = act(two(), 0, { type: 'roll' }, 1);
    expect(G.players[0].pos).toBe(31);
    expect(G.phase).toEqual({ t: 'action', done: false });
  });

  it('sale del aparcamiento y avanza', () => {
    const G = act(two(), 0, { type: 'roll' }, 4);
    expect(G.players[0].pos).toBe(3);
    expect(G.phase).toEqual({ t: 'action', done: false });
  });

  it('no se comparte casilla', () => {
    let G = act(two(), 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'endTurn' });
    G = act(G, 1, { type: 'roll' }, 4);
    expect(G.players[1].pos).toBe(4);
  });

  it('cobra 2000 al pasar por el Banco', () => {
    let G = two();
    G.players[0].pos = 5;
    G = act(G, 0, { type: 'roll' }, 2);
    expect(G.players[0].pos).toBe(7);
    expect(G.players[0].cash).toBe(STARTING_CASH + BANK_BONUS);
  });

  it('da la vuelta al circuito sin volver al aparcamiento', () => {
    let G = two();
    G.players[0].pos = 29;
    G = act(G, 0, { type: 'roll' }, 3);
    expect(G.players[0].pos).toBe(1);
  });

  it('con un 6 se repite turno', () => {
    let G = act(two(), 0, { type: 'roll' }, 6);
    G = act(G, 0, { type: 'endTurn' });
    expect(G.current).toBe(0);
    G = act(G, 0, { type: 'roll' }, 1);
    G = act(G, 0, { type: 'endTurn' });
    expect(G.current).toBe(1);
  });
});

describe('terrenos y construcción', () => {
  it('compra terreno y no deja construir el mismo turno', () => {
    let G = act(two(), 0, { type: 'roll' }, 3); // casilla 2: compra Fujiyama/Boomerang
    G = act(G, 0, { type: 'buyLand', hotel: 'boomerang' });
    expect(G.hotels.boomerang.owner).toBe(0);
    expect(G.players[0].cash).toBe(STARTING_CASH - 500);
    const again = apply(G, 0, { type: 'buyLand', hotel: 'fujiyama' }, scripted());
    expect(again.ok).toBe(false);
  });

  it('compra forzosa a mitad de precio de un solar sin edificios', () => {
    let G = two();
    G.hotels.boomerang.owner = 1;
    G = act(G, 0, { type: 'roll' }, 3);
    G = act(G, 0, { type: 'buyLand', hotel: 'boomerang' });
    expect(G.hotels.boomerang.owner).toBe(0);
    expect(G.players[0].cash).toBe(STARTING_CASH - 250);
    expect(G.players[1].cash).toBe(STARTING_CASH + 250);
  });

  it('permiso de obra: verde paga, H gratis, 2 el doble, rojo nada', () => {
    const base = () => {
      const G = two();
      G.hotels.fujiyama.owner = 0;
      return act(G, 0, { type: 'roll' }, 2); // casilla 1: permiso de obra
    };
    const green = act(base(), 0, { type: 'requestBuild', hotel: 'fujiyama', count: 2 }, 'green');
    expect(green.hotels.fujiyama.built).toBe(2);
    expect(green.players[0].cash).toBe(STARTING_CASH - 3600);

    const free = act(base(), 0, { type: 'requestBuild', hotel: 'fujiyama', count: 1 }, 'H');
    expect(free.hotels.fujiyama.built).toBe(1);
    expect(free.players[0].cash).toBe(STARTING_CASH);

    const double = act(base(), 0, { type: 'requestBuild', hotel: 'fujiyama', count: 1 }, 'double');
    expect(double.players[0].cash).toBe(STARTING_CASH - 4400);

    const red = act(base(), 0, { type: 'requestBuild', hotel: 'fujiyama', count: 1 }, 'red');
    expect(red.hotels.fujiyama.built).toBe(0);
    expect(red.phase).toEqual({ t: 'action', done: true });
  });
});

describe('entradas y estancias', () => {
  const withHotel = () => {
    const G = two();
    G.hotels.boomerang = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[3] = 'boomerang';
    return G;
  };

  it('cobra noches según el dado', () => {
    let G = act(withHotel(), 0, { type: 'roll' }, 4);
    expect(G.phase.t).toBe('stay');
    G = act(G, 0, { type: 'rollNights' }, 4);
    expect(G.players[0].cash).toBe(STARTING_CASH - 1600);
    expect(G.players[1].cash).toBe(STARTING_CASH + 1600);
    expect(G.phase).toEqual({ t: 'action', done: false });
  });

  it('el Ayuntamiento ofrece una entrada por hotel', () => {
    let G = two();
    G.hotels.safari = { owner: 0, built: 1, facilities: false, boughtTurn: -1 };
    G.players[0].pos = 24;
    G = act(G, 0, { type: 'roll' }, 2);
    expect(G.phase).toEqual({ t: 'townHall', hotels: ['safari'] });
    G = act(G, 0, { type: 'placeEntrance', hotel: 'safari', space: 27 });
    expect(G.entrances[27]).toBe('safari');
    expect(G.players[0].cash).toBe(STARTING_CASH - 150);
    expect(G.phase.t).toBe('action');
  });

  it('no se puede poner entrada en una casilla ocupada', () => {
    let G = two();
    G.hotels.fujiyama = { owner: 0, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[6] = 'boomerang';
    G.players[0].pos = 31; // desde la flecha, un 6 llega a la casilla 6
    G = act(G, 0, { type: 'roll' }, 6); // casilla 6: entrada gratis
    const r = apply(G, 0, { type: 'placeEntrance', hotel: 'fujiyama', space: 6 }, scripted());
    expect(r.ok).toBe(false);
    G = act(G, 0, { type: 'placeEntrance', hotel: 'fujiyama', space: 5 });
    expect(G.entrances[5]).toBe('fujiyama');
    expect(G.players[0].cash).toBe(STARTING_CASH);
  });
});

describe('deudas y subastas', () => {
  it('subasta un hotel para pagar una estancia', () => {
    let G = newGame(['Ana', 'Beto', 'Carla'], { order: false });
    G.hotels.president = { owner: 1, built: 4, facilities: true, boughtTurn: -1 }; // 1100/noche
    G.entrances[3] = 'president';
    G.hotels.fujiyama = { owner: 0, built: 0, facilities: false, boughtTurn: -1 };
    G = act(G, 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights' }, 6); // 6600... Ana tiene 12000: paga
    expect(G.players[0].cash).toBe(STARTING_CASH - 6600);

    // Segunda estancia: ya no le llega.
    G.phase = { t: 'stay', hotel: 'president', owner: 1 };
    G = act(G, 0, { type: 'rollNights' }, 6);
    expect(G.phase.t).toBe('debt');
    expect(G.players[0].cash).toBe(0);
    G = act(G, 0, { type: 'auction', hotel: 'fujiyama' });
    // Pujan Beto (1) y Carla (2), en ese orden.
    G = act(G, 1, { type: 'bid', amount: 500 });
    G = act(G, 2, { type: 'bid', amount: 1300 });
    G = act(G, 1, { type: 'pass' });
    expect(G.hotels.fujiyama.owner).toBe(2);
    // Debía 1200 tras pagar 5400; con 1300 paga y le quedan 100.
    expect(G.players[0].cash).toBe(100);
    expect(G.players[0].out).toBe(false);
    expect(G.phase).toEqual({ t: 'action', done: false });
  });

  it('sin pujas el hotel se derriba y, sin bienes, el deudor se arruina', () => {
    let G = two();
    G.hotels.waikiki = { owner: 1, built: 5, facilities: true, boughtTurn: -1 };
    G.entrances[3] = 'waikiki';
    G.hotels.boomerang = { owner: 0, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[2] = 'boomerang';
    setCash(G, 0, 1000);
    G = act(G, 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights' }, 2); // 2000
    G = act(G, 0, { type: 'auction', hotel: 'boomerang' });
    G = act(G, 1, { type: 'pass' });
    expect(G.hotels.boomerang.owner).toBe(null);
    expect(G.entrances[2]).toBe(null);
    expect(G.players[0].out).toBe(true);
    expect(G.phase).toEqual({ t: 'over', winner: 1 });
  });

  it('subastar el solar del permiso anula el pago de la obra', () => {
    let G = two();
    G.hotels.president.owner = 0;
    setCash(G, 0, 1000);
    G.players[0].pos = 0;
    G = act(G, 0, { type: 'roll' }, 2);
    G = act(G, 0, { type: 'requestBuild', hotel: 'president', count: 1 }, 'green');
    expect(G.phase.t).toBe('debt');
    G = act(G, 0, { type: 'auction', hotel: 'president' });
    G = act(G, 1, { type: 'bid', amount: 2000 });
    expect(G.hotels.president).toMatchObject({ owner: 1, built: 0 });
    expect(G.players[0].cash).toBe(3000);
    expect(G.phase).toEqual({ t: 'action', done: true });
  });
});

describe('bancarrota', () => {
  it('a 0 de dinero pero con terrenos se sigue jugando', () => {
    let G = two();
    G.hotels.waikiki = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[4] = 'waikiki'; // casilla 4 (interior Fujiyama / exterior Boomerang): solo para la prueba
    G.hotels.fujiyama = { owner: 0, built: 0, facilities: false, boughtTurn: -1 };
    setCash(G, 0, 600);
    G = act(G, 0, { type: 'roll' }, 5); // flecha, 1, 2, 3, 4
    G = act(G, 0, { type: 'rollNights' }, 3); // 3 × 200 = 600: paga justo
    expect(G.players[0].cash).toBe(0);
    expect(G.players[0].out).toBe(false); // le queda el solar del Fujiyama
  });

  it('a 0 de dinero y sin terrenos ni hoteles queda fuera', () => {
    let G = two();
    G.hotels.waikiki = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[4] = 'waikiki';
    setCash(G, 0, 600);
    G = act(G, 0, { type: 'roll' }, 5);
    G = act(G, 0, { type: 'rollNights' }, 3); // paga justo los 600 que tenía
    expect(G.players[0].cash).toBe(0);
    expect(G.players[0].out).toBe(true);
    expect(G.phase).toEqual({ t: 'over', winner: 1 });
  });
});

describe('billetes', () => {
  it('reparto inicial de las reglas', () => {
    const G = two();
    expect(G.players[0].notes).toEqual({ 5000: 1, 1000: 5, 500: 3, 100: 4, 50: 2 });
    expect(total(STARTING_NOTES)).toBe(STARTING_CASH);
  });

  it('paga justo si puede y recibe los billetes entregados', () => {
    let G = act(two(), 0, { type: 'roll' }, 3);
    G = act(G, 0, { type: 'buyLand', hotel: 'boomerang' }); // 500 a la banca: un billete de 500
    expect(G.players[0].notes).toEqual({ 5000: 1, 1000: 5, 500: 2, 100: 4, 50: 2 });
  });

  it('el que cobra da el cambio con sus billetes', () => {
    let G = two();
    G.players[0].notes = { 5000: 1, 1000: 0, 500: 0, 100: 0, 50: 0 };
    G.players[0].cash = 5000;
    G.hotels.boomerang = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[3] = 'boomerang';
    G = act(G, 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights' }, 3); // 1200
    G = act(G, 1, { type: 'giveChange' }); // Beto da el cambio justo (el que elija el juego)
    expect(G.players[0].cash).toBe(3800);
    expect(G.players[1].cash).toBe(STARTING_CASH + 1200);
    // Beto devolvió 3800 de su bolsillo: 3×1000, 1×500, 3×100.
    expect(G.players[0].notes).toEqual({ 5000: 0, 1000: 3, 500: 1, 100: 3, 50: 0 });
    expect(G.players[1].notes).toEqual({ 5000: 2, 1000: 2, 500: 2, 100: 1, 50: 2 });
  });

  it('el Banco paga 2000 en billetes de 1000', () => {
    let G = two();
    G.players[0].pos = 5;
    G = act(G, 0, { type: 'roll' }, 2);
    expect(G.players[0].notes[1000]).toBe(7);
  });
});

describe('huecos de entrada', () => {
  it('solo hay entrada donde el tablero tiene rectángulo negro', () => {
    const G = two();
    G.hotels.boomerang = { owner: 0, built: 1, facilities: false, boughtTurn: -1 };
    G.hotels.president = { owner: 0, built: 1, facilities: false, boughtTurn: -1 };
    // Casilla 1: su lado exterior (Boomerang) es un tramo gris.
    expect(freeEntranceSpaces(G, 'boomerang')).not.toContain(1);
    expect(freeEntranceSpaces(G, 'boomerang')).toEqual([2, 3, 4, 5]);
    // Casilla 8: el lado del President también es gris.
    expect(freeEntranceSpaces(G, 'president')).not.toContain(8);
  });

  it('desde un lado gris no se compra el terreno', () => {
    let G = two();
    G.players[0].pos = 7;
    G = act(G, 0, { type: 'roll' }, 1); // casilla 8: el lado del President es gris
    expect(apply(G, 0, { type: 'buyLand', hotel: 'president' }, scripted()).ok).toBe(false);
    G = act(G, 0, { type: 'buyLand', hotel: 'etoile' });
    expect(G.hotels.etoile.owner).toBe(0);
  });
});

describe('tirada inicial', () => {
  it('empieza quien saca más', () => {
    let G = newGame(['Ana', 'Beto', 'Carla']);
    expect(G.phase.t).toBe('order');
    G = act(G, 0, { type: 'roll' }, 3);
    G = act(G, 1, { type: 'roll' }, 5);
    G = act(G, 2, { type: 'roll' }, 2);
    expect(G.phase).toEqual({ t: 'roll' });
    expect(G.current).toBe(1);
    expect(G.players.every((p) => p.pos === 0)).toBe(true); // nadie se mueve
    // Y el turno sigue a partir de Beto: Beto, Carla, Ana…
    G = act(G, 1, { type: 'roll' }, 1);
    G = act(G, 1, { type: 'endTurn' });
    expect(G.current).toBe(2);
  });

  it('los empatados en lo más alto vuelven a tirar', () => {
    let G = newGame(['Ana', 'Beto', 'Carla']);
    G = act(G, 0, { type: 'roll' }, 6);
    G = act(G, 1, { type: 'roll' }, 2);
    G = act(G, 2, { type: 'roll' }, 6);
    expect(G.phase).toMatchObject({ t: 'order', contenders: [0, 2], next: 0 });
    expect(G.current).toBe(0);
    expect(apply(G, 1, { type: 'roll' }, scripted(4)).ok).toBe(false); // Beto ya no tira
    G = act(G, 0, { type: 'roll' }, 3);
    G = act(G, 2, { type: 'roll' }, 4);
    expect(G.phase).toEqual({ t: 'roll' });
    expect(G.current).toBe(2);
  });
});

import { risksAhead } from './danger';
describe('peligro', () => {
  it('señala las entradas rivales a 1..6 casillas', () => {
    const G = newGame(['A', 'B'], { order: false });
    G.players[0].pos = 31;
    G.hotels.royal.owner = 1;
    G.hotels.royal.built = 1;
    G.entrances[3] = 'royal';
    G.entrances[2] = 'royal';
    G.hotels.royal.owner = 1;
    const r = risksAhead(G, 0);
    expect(r.spaces).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.risks.map((x) => x.steps)).toEqual([2, 3]);
    expect(r.risks[0].max).toBe(r.risks[0].min * 6);
    G.hotels.royal.owner = 0;
    expect(risksAhead(G, 0).risks).toEqual([]);
  });
});

describe('peligro con casillas ocupadas', () => {
  it('cuenta que el coche salta a la siguiente casilla libre', () => {
    const G = newGame(['A', 'B', 'C'], { order: false });
    G.players[0].pos = 10;
    G.players[1].pos = 12;
    G.players[2].pos = 16;
    G.hotels.royal.owner = 2;
    G.hotels.royal.built = 1;
    G.entrances[12] = 'royal';
    G.entrances[17] = 'royal';
    const r = risksAhead(G, 0);
    // 1→11, 2→13 (12 ocupada), 3→13, 4→14, 5→15, 6→17 (16 ocupada)
    expect(r.spaces).toEqual([11, 13, 13, 14, 15, 17]);
    expect(r.risks.map((x) => [x.steps, x.space])).toEqual([[6, 17]]);
  });
});

describe('pagar a mano', () => {
  const withHotel = () => {
    const G = two();
    G.hotels.boomerang = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[3] = 'boomerang';
    return G;
  };

  it('compra con los billetes elegidos y la banca da el cambio', () => {
    let G = act(two(), 0, { type: 'roll' }, 3);
    // 500 de terreno pagados con un billete de 1000: vuelven 500.
    G = act(G, 0, { type: 'buyLand', hotel: 'boomerang', notes: { 5000: 0, 1000: 1, 500: 0, 100: 0, 50: 0 } });
    expect(G.players[0].cash).toBe(STARTING_CASH - 500);
    expect(G.players[0].notes).toEqual({ 5000: 1, 1000: 4, 500: 4, 100: 4, 50: 2 });
  });

  it('rechaza billetes que no tienes o que no llegan', () => {
    const G = act(two(), 0, { type: 'roll' }, 3);
    const short = apply(G, 0, { type: 'buyLand', hotel: 'boomerang', notes: { 5000: 0, 1000: 0, 500: 0, 100: 4, 50: 0 } }, scripted());
    expect(short.ok).toBe(false);
    const notMine = apply(G, 0, { type: 'buyLand', hotel: 'boomerang', notes: { 5000: 2, 1000: 0, 500: 0, 100: 0, 50: 0 } }, scripted());
    expect(notMine.ok).toBe(false);
    const junk = apply(G, 0, { type: 'buyLand', hotel: 'boomerang', notes: { 5000: -1 } as never }, scripted());
    expect(junk.ok).toBe(false);
  });

  it('estancia: con holdPay espera a que elijas los billetes', () => {
    let G = act(withHotel(), 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights', holdPay: true }, 4); // 1600
    expect(G.phase.t).toBe('pay');
    expect(G.players[0].cash).toBe(STARTING_CASH); // aún no ha pagado
    expect(apply(G, 1, { type: 'pay' }, scripted()).ok).toBe(false); // no es quien paga
    G = act(G, 0, { type: 'pay', notes: { 5000: 0, 1000: 2, 500: 0, 100: 0, 50: 0 } });
    // Pagó 2000 por 1600: ahora Beto le devuelve 400 (le toca a él).
    expect(G.phase.t).toBe('change');
    G = act(G, 1, { type: 'giveChange', notes: { 5000: 0, 1000: 0, 500: 0, 100: 4, 50: 0 } });
    expect(G.players[0].cash).toBe(STARTING_CASH - 1600);
    expect(G.players[1].cash).toBe(STARTING_CASH + 1600);
    expect(G.phase).toEqual({ t: 'action', done: false });
    expect(G.stats.biggestStay?.amount).toBe(1600);
  });

  it('permiso concedido con holdPay: se construye al pagar', () => {
    let G = two();
    G.hotels.fujiyama.owner = 0;
    G = act(G, 0, { type: 'roll' }, 2);
    G = act(G, 0, { type: 'requestBuild', hotel: 'fujiyama', count: 1, holdPay: true }, 'green');
    expect(G.phase.t).toBe('pay');
    expect(G.hotels.fujiyama.built).toBe(0);
    G = act(G, 0, { type: 'pay' }); // sin billetes: los elige el juego
    expect(G.hotels.fujiyama.built).toBe(1);
    expect(G.phase).toEqual({ t: 'action', done: true });
  });

  it('sin dinero para todo, holdPay no espera: va a la deuda como siempre', () => {
    let G = withHotel();
    setCash(G, 0, 500);
    G = act(G, 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights', holdPay: true }, 6);
    expect(G.phase.t).not.toBe('pay');
  });
});

describe('dar el cambio', () => {
  const setup = () => {
    let G = two();
    G.players[0].notes = { 5000: 1, 1000: 0, 500: 0, 100: 0, 50: 0 };
    G.players[0].cash = 5000;
    G.hotels.boomerang = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[3] = 'boomerang';
    G = act(G, 0, { type: 'roll' }, 4);
    return act(G, 0, { type: 'rollNights' }, 3); // 1200, paga con 5000
  };

  it('quien cobra de más devuelve él el cambio (le toca aunque no sea su turno)', () => {
    let G = setup();
    expect(G.phase).toMatchObject({ t: 'change', by: 1, to: 0, amount: 3800 });
    expect(G.players[0].cash).toBe(0); // aún espera su cambio
    expect(apply(G, 0, { type: 'giveChange' }, scripted()).ok).toBe(false); // no le toca
    G = act(G, 1, { type: 'giveChange', notes: { 5000: 0, 1000: 3, 500: 1, 100: 3, 50: 0 } });
    expect(G.players[0].cash).toBe(3800);
    expect(G.players[1].cash).toBe(STARTING_CASH + 1200);
    expect(G.phase).toEqual({ t: 'action', done: false });
  });

  it('el cambio tiene que ser justo y con billetes que tenga', () => {
    const G = setup();
    expect(apply(G, 1, { type: 'giveChange', notes: { 5000: 0, 1000: 4, 500: 0, 100: 0, 50: 0 } }, scripted()).ok).toBe(false);
    expect(apply(G, 1, { type: 'giveChange', notes: { 5000: 0, 1000: 0, 500: 0, 100: 38, 50: 0 } }, scripted()).ok).toBe(false);
    // Sin elegir: el cambio justo que dé el juego.
    const auto = act(G, 1, { type: 'giveChange' });
    expect(auto.players[0].cash).toBe(3800);
  });

  it('si no tiene el cambio justo, cambia la banca (sin fase)', () => {
    let G = two();
    G.players[0].notes = { 5000: 1, 1000: 0, 500: 0, 100: 0, 50: 0 };
    G.players[0].cash = 5000;
    G.players[1].notes = { 5000: 0, 1000: 0, 500: 0, 100: 0, 50: 0 };
    G.players[1].cash = 0;
    G.hotels.boomerang = { owner: 1, built: 1, facilities: false, boughtTurn: -1 };
    G.entrances[3] = 'boomerang';
    G = act(G, 0, { type: 'roll' }, 4);
    G = act(G, 0, { type: 'rollNights' }, 3);
    expect(G.phase.t).not.toBe('change');
    expect(G.players[0].cash).toBe(3800);
  });
});
