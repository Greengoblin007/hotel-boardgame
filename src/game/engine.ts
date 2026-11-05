// Motor del juego: estado puro + función `apply` que valida y ejecuta acciones.
// Lo usan tanto la partida local como el servidor online (que es la autoridad).

import { bi } from './i18n';
import { BANK_AFTER, LAP, SPACES, TOWN_HALL_AFTER, entranceSpaces, nextSpace, spaceNumber } from './board';
import { money } from './format';
import { BANK_BONUS, HOTELS, HOTEL_IDS, type HotelId } from './hotels';
import {
  DENOMS, STARTING_NOTES, add as addNotes, breakdown, choosePayment, emptyNotes, exact, sub as subNotes, total,
  type Notes,
} from './wallet';

/** Dificultad de un jugador IA. */
export type AiLevel = 'easy' | 'normal' | 'hard';

export const PLAYER_COLORS = ['#d9453b', '#2f6fd6', '#2f9e55', '#e8b417'];

/** Un color libre (índice de PLAYER_COLORS): el preferido si nadie lo tiene; si no, el primero libre. */
export function freeColor(taken: number[], prefer?: number): number {
  if (prefer !== undefined && Number.isInteger(prefer) && prefer >= 0 && prefer < PLAYER_COLORS.length && !taken.includes(prefer)) return prefer;
  return PLAYER_COLORS.findIndex((_, i) => !taken.includes(i));
}
export const MIN_PLAYERS = 2;
/** Largo máximo de un nombre de jugador (más largo desbordaría fichas, dados y avisos). */
export const NAME_MAX = 12;
export const MAX_PLAYERS = 4;
/** Las pujas van de 50 en 50, como los billetes más pequeños. */
export const BID_STEP = 50;

export type BuildFace = 'green' | 'red' | 'H' | 'double';
/** Dado de permisos: 3 verdes, 1 rojo, 1 «H» y 1 «2». */
export const BUILD_DIE: BuildFace[] = ['green', 'green', 'green', 'red', 'H', 'double'];

export interface Player {
  id: number;
  name: string;
  color: string;
  /** Total de `notes` (se mantiene sincronizado). */
  cash: number;
  notes: Notes;
  pos: number;
  out: boolean;
  /** Lo juega la IA (y con qué carácter). */
  bot?: boolean;
  /** Dificultad de la IA (partidas antiguas: 'cautious' / 'aggressive'; ver levelOf en ai.ts). */
  ai?: AiLevel;
}

export interface HotelState {
  owner: number | null;
  /** Edificios construidos (0 = solar). */
  built: number;
  facilities: boolean;
  /** Turno en que se compró el terreno: no se puede construir ese mismo turno. */
  boughtTurn: number;
}

export interface Debt {
  debtor: number;
  amount: number;
  /** Jugador que cobra, o null si es la banca. */
  creditor: number | null;
  /** Deuda por un permiso concedido: si se subasta ese mismo solar, se anula. */
  build?: { hotel: HotelId; count: number };
  /** Deuda por una estancia (para las estadísticas de ingresos del hotel). */
  stay?: HotelId;
}

/** Estadísticas de la partida, para la pantalla final. */
export interface Stats {
  stayPaid: number[];
  stayEarned: number[];
  bankBonus: number[];
  hotelIncome: Partial<Record<HotelId, number>>;
  biggestStay: { amount: number; payer: number; owner: number; hotel: HotelId; nights: number } | null;
  sixes: number[];
  /** Jugadores arruinados, en orden. */
  outOrder: number[];
  /** Patrimonio de cada jugador al final de cada turno (para la gráfica final). */
  worth?: number[][];
}

const emptyStats = (n: number): Stats => ({
  stayPaid: Array(n).fill(0), stayEarned: Array(n).fill(0), bankBonus: Array(n).fill(0),
  hotelIncome: {}, biggestStay: null, sixes: Array(n).fill(0), outOrder: [],
  worth: [Array(n).fill(total(STARTING_NOTES))],
});

/** Dinero más lo que costó todo lo que tiene (terrenos, edificios y zonas recreativas). */
export function netWorth(G: GameState, id: number): number {
  return G.players[id].cash + HOTEL_IDS.filter((h) => G.hotels[h].owner === id).reduce((s, h) => {
    const x = G.hotels[h];
    return s + HOTELS[h].land + buildCost(h, 0, x.built) + (x.facilities ? HOTELS[h].facilities : 0);
  }, 0);
}

function snapshotWorth(G: GameState) {
  const w = (G.stats.worth ??= []);
  w.push(G.players.map((p) => (p.out ? 0 : netWorth(G, p.id))));
  // Partidas larguísimas: se aclara la serie quitando un punto de cada dos (sin perder el principio).
  if (w.length > 400) G.stats.worth = w.filter((_, i) => i === 0 || i === w.length - 1 || i % 2 === 0);
}

export type Phase =
  /**
   * Tirada inicial: cada aspirante tira el dado (por orden); empieza quien saque más.
   * Si hay empate en lo más alto, solo los empatados vuelven a tirar.
   */
  | { t: 'order'; contenders: number[]; next: number; rolls: (number | null)[] }
  | { t: 'roll' }
  | { t: 'townHall'; hotels: HotelId[] }
  | { t: 'stay'; hotel: HotelId; owner: number }
  | { t: 'action'; done: boolean }
  | { t: 'debt'; debt: Debt }
  /**
   * Pago a mano: el importe ya se sabe (estancia, permiso concedido) y quien paga elige los
   * billetes (jugada `pay`). Solo si la jugada lo pidió (`holdPay`) y le llega el dinero.
   */
  | { t: 'pay'; debt: Debt; resume: Phase }
  /**
   * Dar el cambio: quien cobró (`by`) devuelve a quien le pagó de más (`to`) el cambio
   * justo (`amount`), eligiendo él los billetes (jugada `giveChange`). Le toca a `by`,
   * aunque no sea su turno; luego sigue la partida (`resume`).
   */
  | { t: 'change'; by: number; to: number; amount: number; resume: Phase }
  | {
      t: 'auction';
      debt: Debt;
      hotel: HotelId;
      seller: number;
      bid: number;
      bidder: number | null;
      /** Jugadores que aún no han pasado, en orden de puja. */
      active: number[];
      /** Índice en `active` de quien tiene la palabra. */
      turn: number;
    }
  | { t: 'over'; winner: number };

export type Roll =
  | { kind: 'move'; value: number; by: number }
  | { kind: 'order'; value: number; by: number }
  | { kind: 'nights'; value: number; by: number }
  | { kind: 'build'; face: BuildFace; by: number };

/** Lo que acaba de pasar, para efectos de sonido y animaciones (solo la última acción). */
export type Fx =
  | { t: 'bank'; step: number }
  | { t: 'pay' } | { t: 'buy' } | { t: 'build' } | { t: 'free' } | { t: 'denied' }
  | { t: 'entrance' } | { t: 'gavel' } | { t: 'bid' } | { t: 'demolish' }
  | { t: 'debt' } | { t: 'bankrupt' } | { t: 'win' }
  /** Dinero que cambia de manos (null = la banca), para animar los billetes. */
  /** Pago. `handed`: lo que entrega en billetes (si se pasa del importe); `change`: el cambio que
   *  le devuelven, y `bankChange` si lo da la banca (quien cobra no tenía el cambio justo). */
  | { t: 'money'; from: number | null; to: number | null; amount: number; handed?: number; change?: number; bankChange?: boolean; isChange?: boolean };

/** Mensaje con el resultado de la última jugada, para el panel del turno. */
export interface Notice {
  text: string;
  sub?: string;
  tone: 'good' | 'bad' | 'warn' | 'info';
}

export interface GameState {
  /** Identifica la partida (para no apuntarla dos veces en el historial). */
  id?: string;
  players: Player[];
  hotels: Record<HotelId, HotelState>;
  /** Entrada en cada casilla: el hotel al que da acceso, o null. */
  entrances: (HotelId | null)[];
  current: number;
  /** Contador global de turnos (los turnos extra por sacar 6 también cuentan). */
  turn: number;
  phase: Phase;
  /** Se ha sacado un 6: al terminar, el mismo jugador vuelve a tirar. */
  extraTurn: boolean;
  lastRoll: Roll | null;
  /** Se incrementa con cada tirada, para animar los dados. */
  rollSeq: number;
  fx: Fx[];
  /** Resultado de la última acción (se borra con cada acción nueva). */
  notice: Notice | null;
  stats: Stats;
  /** Se incrementa con cada acción aplicada. */
  fxSeq: number;
  /** Cuándo empezó y terminó la partida (ms de Date.now), para el reloj de partida. */
  startedAt?: number;
  endedAt?: number;
  /** Última jugada (quién y qué): los demás la ven hacer con un puntero fantasma. */
  last?: { by: number; action: Action };
  log: string[];
}

export type Action =
  | { type: 'roll' }
  // `notes`: los billetes que entrega quien paga (pago a mano); sin ellos, los elige el juego.
  // `holdPay`: el importe sale del dado; en vez de pagar ya, espera a la jugada `pay`.
  | { type: 'rollNights'; holdPay?: boolean }
  | { type: 'placeEntrance'; hotel: HotelId; space: number; notes?: Notes }
  | { type: 'skip' }
  | { type: 'buyLand'; hotel: HotelId; notes?: Notes }
  | { type: 'requestBuild'; hotel: HotelId; count: number; holdPay?: boolean }
  | { type: 'freeBuild'; hotel: HotelId }
  | { type: 'buyFacilities'; hotel: HotelId; notes?: Notes }
  | { type: 'pay'; notes?: Notes }
  | { type: 'giveChange'; notes?: Notes }
  | { type: 'endTurn' }
  | { type: 'auction'; hotel: HotelId }
  | { type: 'bid'; amount: number }
  | { type: 'pass' };

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

export type Rng = () => number;

const die = (rng: Rng) => 1 + Math.floor(rng() * 6);

// ---------------------------------------------------------------------------
// Creación

/** `order: false` empieza directamente con el primer jugador (para pruebas); `bots`: asientos de la IA. */
export function newGame(
  names: string[],
  { order = true, bots = [], levels = {}, colors }: {
    order?: boolean; bots?: number[]; levels?: Record<number, AiLevel>;
    /** Color elegido por cada jugador (índices de PLAYER_COLORS, sin repetir); si no, por orden. */
    colors?: number[];
  } = {},
): GameState {
  if (names.length < MIN_PLAYERS || names.length > MAX_PLAYERS) {
    throw new Error(`Hacen falta entre ${MIN_PLAYERS} y ${MAX_PLAYERS} jugadores`);
  }
  const okColors = !!colors && colors.length === names.length && new Set(colors).size === colors.length
    && colors.every((c) => Number.isInteger(c) && c >= 0 && c < PLAYER_COLORS.length);
  const hotels = Object.fromEntries(
    HOTEL_IDS.map((h) => [h, { owner: null, built: 0, facilities: false, boughtTurn: -1 }]),
  ) as Record<HotelId, HotelState>;
  return {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    startedAt: Date.now(),
    players: names.map((name, id) => ({
      id, name: name.slice(0, NAME_MAX), color: PLAYER_COLORS[okColors ? colors![id] : id], cash: total(STARTING_NOTES), notes: { ...STARTING_NOTES }, pos: 0, out: false,
      ...(bots.includes(id) ? { bot: true, ai: levels[id] ?? 'normal' } : {}),
    })),
    hotels,
    entrances: SPACES.map(() => null),
    current: 0,
    turn: 0,
    phase: order
      ? { t: 'order', contenders: names.map((_, i) => i), next: 0, rolls: names.map(() => null) }
      : { t: 'roll' },
    extraTurn: false,
    lastRoll: null,
    rollSeq: 0,
    fx: [],
    notice: null,
    stats: emptyStats(names.length),
    fxSeq: 0,
    log: [
      bi(
        'Empieza la partida. Cada jugador recibe $12.000: un billete de $5.000, 5 de $1.000, 3 de $500, 4 de $100 y 2 de $50.',
        'The game begins. Each player gets $12,000: one $5,000 note, five $1,000, three $500, four $100 and two $50.',
      ),
      ...(order ? [bi('Tirada inicial: empieza quien saque más.', 'Starting roll: the highest roll goes first.')] : []),
    ],
  };
}

// ---------------------------------------------------------------------------
// Consultas (también las usa la interfaz)

export const activePlayers = (G: GameState) => G.players.filter((p) => !p.out);

export function ownedHotels(G: GameState, player: number): HotelId[] {
  return HOTEL_IDS.filter((h) => G.hotels[h].owner === player);
}

/** Precio por noche actual del hotel (0 si no tiene edificio principal). */
export function nightlyRate(G: GameState, hotel: HotelId): number {
  const h = G.hotels[hotel];
  const def = HOTELS[hotel];
  if (h.built === 0) return 0;
  return h.facilities ? def.facilitiesNightly : def.nightly[h.built - 1];
}

export function stars(G: GameState, hotel: HotelId): number {
  const h = G.hotels[hotel];
  const def = HOTELS[hotel];
  if (h.built === 0) return 0;
  return h.facilities ? def.facilitiesStars : def.stars[h.built - 1];
}

export const isComplete = (G: GameState, hotel: HotelId) =>
  G.hotels[hotel].built === HOTELS[hotel].buildings.length;

/**
 * Casillas libres junto al terreno del hotel donde se puede poner una entrada (con hueco negro).
 * La caja trae 30 entradas, pero cabe una por casilla y solo 29 casillas tienen hueco,
 * así que ese límite nunca llega a aplicarse y no hace falta comprobarlo.
 */
export function freeEntranceSpaces(G: GameState, hotel: HotelId): number[] {
  return entranceSpaces(hotel).filter((i) => G.entrances[i] === null);
}

export function buildCost(hotel: HotelId, from: number, count: number): number {
  return HOTELS[hotel].buildings.slice(from, from + count).reduce((a, b) => a + b, 0);
}

/** Valor de compra del terreno para `player` desde la casilla actual, o null si no puede. */
export function landPrice(G: GameState, player: number, hotel: HotelId): number | null {
  const h = G.hotels[hotel];
  if (h.owner === null) return HOTELS[hotel].land;
  if (h.owner !== player && h.built === 0) return HOTELS[hotel].land / 2; // compra forzosa
  return null;
}

/** Quién debe actuar ahora (en subastas puja otro jugador distinto del del turno). */
export function actorToMove(G: GameState): number | null {
  const p = G.phase;
  if (p.t === 'over') return null;
  if (p.t === 'auction') return p.active[p.turn];
  if (p.t === 'change') return p.by;
  return G.current;
}

export const bankBonusActive = (G: GameState) =>
  !(G.players.length >= 3 && activePlayers(G).length <= 2);

// ---------------------------------------------------------------------------
// Acciones

/**
 * Aplica una jugada. Las jugadas llegan de la red, así que primero se comprueba que tengan
 * la forma esperada, y cualquier fallo inesperado se devuelve como error en vez de romper
 * el servidor.
 */
export function apply(prev: GameState, actor: number, action: Action, rng: Rng): Result {
  const bad: Result = { ok: false, error: bi('Jugada no válida', 'Invalid move') };
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') return bad;
  const a = action as unknown as Record<string, unknown>;
  if ('hotel' in a && !HOTEL_IDS.includes(a.hotel as HotelId)) return bad;
  for (const k of ['space', 'count', 'amount'] as const) {
    if (k in a && !Number.isSafeInteger(a[k])) return bad;
  }
  if ('notes' in a && a.notes !== undefined && !isNotes(a.notes)) return bad;
  try {
    return applyChecked(prev, actor, action, rng);
  } catch {
    return bad;
  }
}

/** Billetes bien formados (llegan de la red): un número entero, de 0 en adelante, por tipo. */
function isNotes(v: unknown): v is Notes {
  if (!v || typeof v !== 'object') return false;
  const n = v as Record<string, unknown>;
  return Object.keys(n).every((k) => DENOMS.some((d) => String(d) === k))
    && DENOMS.every((d) => n[d] === undefined || (Number.isSafeInteger(n[d]) && (n[d] as number) >= 0));
}

/** Los billetes elegidos, si los tiene y llegan al importe; si no, `false` (jugada no válida). */
function chosenNotes(G: GameState, payer: number, amount: number, notes: Notes | undefined): Notes | undefined | false {
  if (!notes) return undefined;
  const full = { ...emptyNotes(), ...notes };
  const wallet = G.players[payer].notes;
  if (DENOMS.some((d) => full[d] > wallet[d]) || total(full) < amount) return false;
  return full;
}

function applyChecked(prev: GameState, actor: number, action: Action, rng: Rng): Result {
  const G: GameState = structuredClone(prev);
  G.fx = [];
  G.stats ??= emptyStats(G.players.length); // partidas guardadas antes de las estadísticas
  G.notice = null;
  G.fxSeq = (G.fxSeq ?? 0) + 1;
  const fail = (error: string): Result => ({ ok: false, error });
  const phase = G.phase;

  if (phase.t === 'over') return fail(bi('La partida ha terminado', 'The game is over'));
  if (actor !== actorToMove(G)) return fail(bi('No es tu turno', 'It\'s not your turn'));

  const me = G.players[actor];
  const space = SPACES[me.pos];

  switch (action.type) {
    case 'roll': {
      if (phase.t === 'order') {
        orderRoll(G, phase, actor, rng);
        break;
      }
      if (phase.t !== 'roll') return fail(bi('Ahora no toca tirar', 'It\'s not time to roll'));
      const value = die(rng);
      G.lastRoll = { kind: 'move', value, by: actor };
      G.rollSeq++;
      G.extraTurn = value === 6;
      if (value === 6) G.stats.sixes[actor]++;
      log(G, bi('{who} saca un {n}.', '{who} rolls a {n}.', { who: me.name, n: value }));
      move(G, value);
      break;
    }

    case 'rollNights': {
      if (phase.t !== 'stay') return fail(bi('Ahora no toca tirar las noches', 'It\'s not time to roll for nights'));
      const nights = die(rng);
      G.lastRoll = { kind: 'nights', value: nights, by: actor };
      G.rollSeq++;
      const amount = nights * nightlyRate(G, phase.hotel);
      const owner = G.players[phase.owner];
      const stayP = { who: me.name, n: nights, hotel: HOTELS[phase.hotel].name, owner: owner.name, price: { m: amount } };
      log(G, nights === 1
        ? bi('{who} se aloja {n} noche en el {hotel} de {owner}: {price}.', "{who} stays {n} night at {owner}'s {hotel}: {price}.", stayP)
        : bi('{who} se aloja {n} noches en el {hotel} de {owner}: {price}.', "{who} stays {n} nights at {owner}'s {hotel}: {price}.", stayP));
      fx(G, { t: 'pay' });
      G.notice = {
        text: bi('{who} paga {price} a {owner}', '{who} pays {price} to {owner}', stayP),
        sub: nights === 1 ? bi('{n} noche en el {hotel}', '{n} night at the {hotel}', stayP) : bi('{n} noches en el {hotel}', '{n} nights at the {hotel}', stayP),
        tone: 'bad',
      };
      const paidBefore = G.stats.stayPaid[actor];
      pay(G, { debtor: actor, amount, creditor: phase.owner, stay: phase.hotel }, { t: 'action', done: false }, action.holdPay);
      // La estancia más cara cuenta lo que se ha pagado de verdad (si no llega, paga una parte;
      // a mano, lo paga entero en cuanto elija los billetes).
      const paid = G.phase.t === 'pay' ? amount : G.stats.stayPaid[actor] - paidBefore;
      if (paid > 0 && (!G.stats.biggestStay || paid > G.stats.biggestStay.amount)) {
        G.stats.biggestStay = { amount: paid, payer: actor, owner: phase.owner, hotel: phase.hotel, nights };
      }
      break;
    }

    case 'placeEntrance': {
      const { hotel, space: target } = action;
      const free = phase.t === 'action';
      if (phase.t === 'townHall') {
        if (!phase.hotels.includes(hotel)) return fail(bi('Ese hotel no puede poner entrada ahora', 'That hotel can\'t get an entrance now'));
      } else if (phase.t === 'action') {
        if (space.kind !== 'freeEntrance' || phase.done) return fail(bi('Aquí no hay entrada gratis', 'There is no free entrance here'));
      } else {
        return fail(bi('Ahora no se pueden poner entradas', 'Entrances can\'t be placed now'));
      }
      const h = G.hotels[hotel];
      if (h.owner !== actor) return fail(bi('Ese hotel no es tuyo', 'That hotel isn\'t yours'));
      if (h.built === 0) return fail(bi('Primero hay que construir el edificio principal', 'The main building must be built first'));
      if (!freeEntranceSpaces(G, hotel).includes(target)) return fail(bi('Esa casilla no está libre junto a tu terreno', 'That space isn\'t free next to your land'));
      const cost = free ? 0 : HOTELS[hotel].entrance;
      if (me.cash < cost) return fail(bi('No tienes dinero para la entrada', 'You can\'t afford the entrance'));
      const entNotes = chosenNotes(G, actor, cost, action.notes);
      if (entNotes === false) return fail(bi('Esos billetes no llegan', "Those banknotes aren't enough"));
      transfer(G, actor, null, cost, undefined, entNotes);
      G.entrances[target] = hotel;
      fx(G, { t: 'entrance' });
      G.notice = {
        text: bi('{who} pone una entrada', '{who} places an entrance', { who: me.name }),
        sub: free ? bi('en el {hotel}, gratis', 'at the {hotel}, free', { hotel: HOTELS[hotel].name }) : bi('en el {hotel} por {price}', 'at the {hotel} for {price}', { hotel: HOTELS[hotel].name, price: { m: cost } }),
        tone: 'good',
      };
      const entP = { who: me.name, hotel: HOTELS[hotel].name, space: spaceNumber(target), price: { m: cost } };
      log(G, free
        ? bi('{who} pone una entrada del {hotel} en la casilla {space} (gratis).', '{who} places an entrance for the {hotel} on space {space} (free).', entP)
        : bi('{who} pone una entrada del {hotel} en la casilla {space} por {price}.', '{who} places an entrance for the {hotel} on space {space} for {price}.', entP));
      if (phase.t === 'townHall') {
        const left = phase.hotels.filter((x) => x !== hotel && freeEntranceSpaces(G, x).length > 0);
        if (left.length) G.phase = { t: 'townHall', hotels: left };
        else land(G);
      } else {
        G.phase = { t: 'action', done: true };
      }
      break;
    }

    case 'skip': {
      if (phase.t === 'townHall') land(G);
      else if (phase.t === 'action') G.phase = { t: 'action', done: true };
      else return fail(bi('No hay nada que saltar', 'There is nothing to skip'));
      break;
    }

    case 'buyLand': {
      if (phase.t !== 'action' || phase.done || space.kind !== 'buy') return fail(bi('Aquí no se puede comprar terreno', 'You can\'t buy land here'));
      const { hotel } = action;
      if (space.inner !== hotel && space.outer !== hotel) return fail(bi('Ese terreno no linda con esta casilla', 'That land doesn\'t border this space'));
      const price = landPrice(G, actor, hotel);
      if (price === null) return fail(bi('Ese terreno no está a la venta', 'That land isn\'t for sale'));
      if (me.cash < price) return fail(bi('No tienes dinero suficiente', 'You don\'t have enough money'));
      const h = G.hotels[hotel];
      const landNotes = chosenNotes(G, actor, price, action.notes);
      if (landNotes === false) return fail(bi('Esos billetes no llegan', "Those banknotes aren't enough"));
      transfer(G, actor, h.owner, price, undefined, landNotes);
      G.notice = h.owner !== null
        ? { text: bi('Compra forzosa del {hotel}', 'Forced purchase of the {hotel}', { hotel: HOTELS[hotel].name }), sub: bi('{who} paga {price} a {owner}', '{who} pays {price} to {owner}', { who: me.name, price: { m: price }, owner: G.players[h.owner].name }), tone: 'good' }
        : { text: bi('{who} compra el terreno del {hotel}', '{who} buys the {hotel} land', { who: me.name, hotel: HOTELS[hotel].name }), sub: bi('por {price}', 'for {price}', { price: { m: price } }), tone: 'good' };
      if (h.owner !== null) {
        log(G, bi('{who} compra a la fuerza el terreno del {hotel} a {owner} por {price}.', '{who} force-buys the {hotel} land from {owner} for {price}.',
          { who: me.name, hotel: HOTELS[hotel].name, owner: G.players[h.owner].name, price: { m: price } }));
      } else {
        log(G, bi('{who} compra el terreno del {hotel} por {price}.', '{who} buys the {hotel} land for {price}.', { who: me.name, hotel: HOTELS[hotel].name, price: { m: price } }));
      }
      h.owner = actor;
      h.boughtTurn = G.turn;
      fx(G, { t: 'buy' });
      G.phase = { t: 'action', done: true };
      break;
    }

    case 'requestBuild': {
      if (phase.t !== 'action' || phase.done || space.kind !== 'build') return fail(bi('Aquí no se pide permiso de obra', 'You can\'t ask for a building permit here'));
      const { hotel, count } = action;
      const h = G.hotels[hotel];
      if (h.owner !== actor) return fail(bi('Ese terreno no es tuyo', 'That land isn\'t yours'));
      if (h.boughtTurn === G.turn) return fail(bi('Has comprado ese terreno en este turno', 'You bought that land this turn'));
      if (!Number.isInteger(count) || count < 1 || h.built + count > HOTELS[hotel].buildings.length) {
        return fail(bi('Número de edificios no válido', 'Invalid number of buildings'));
      }
      const face = BUILD_DIE[Math.floor(rng() * 6)];
      G.lastRoll = { kind: 'build', face, by: actor };
      G.rollSeq++;
      const base = buildCost(hotel, h.built, count);
      // «3 edificios en el Royal» (un mensaje dentro de otro: se traduce a cada idioma por su cuenta).
      const what = count === 1
        ? bi('{n} edificio en el {hotel}', '{n} building at the {hotel}', { n: count, hotel: HOTELS[hotel].name })
        : bi('{n} edificios en el {hotel}', '{n} buildings at the {hotel}', { n: count, hotel: HOTELS[hotel].name });
      const done: Phase = { t: 'action', done: true };
      if (face === 'red') {
        log(G, bi('{who} pide permiso para {what}: denegado.', '{who} asks for a permit for {what}: denied.', { who: me.name, what }));
        fx(G, { t: 'denied' });
        G.notice = { text: bi('Permiso de obra denegado', 'Building permit denied'), sub: bi('{who} no construye en el {hotel}', '{who} builds nothing at the {hotel}', { who: me.name, hotel: HOTELS[hotel].name }), tone: 'bad' };
        G.phase = done;
      } else if (face === 'H') {
        log(G, bi('{who} pide permiso para {what}: ¡H, gratis!', '{who} asks for a permit for {what}: H, free!', { who: me.name, what }));
        fx(G, { t: 'free' });
        G.notice = { text: bi('¡H! {who} construye gratis', 'H! {who} builds for free', { who: me.name }), sub: what, tone: 'good' };
        h.built += count;
        G.phase = done;
      } else {
        const cost = face === 'double' ? base * 2 : base;
        const permP = { who: me.name, what, price: { m: cost } };
        log(G, face === 'double'
          ? bi('{who} pide permiso para {what}: concedido pagando el doble ({price}).', '{who} asks for a permit for {what}: granted at double price ({price}).', permP)
          : bi('{who} pide permiso para {what}: concedido ({price}).', '{who} asks for a permit for {what}: granted ({price}).', permP));
        fx(G, { t: 'build' });
        G.notice = face === 'double'
          ? { text: bi('Concedido… pagando el doble', 'Granted… at double price'), sub: bi('{what}: {who} paga {price}', '{what}: {who} pays {price}', permP), tone: 'warn' }
          : { text: bi('¡Permiso de obra concedido!', 'Building permit granted!'), sub: bi('{what}: {who} paga {price}', '{what}: {who} pays {price}', permP), tone: 'good' };
        pay(G, { debtor: actor, amount: cost, creditor: null, build: { hotel, count } }, done, action.holdPay);
      }
      break;
    }

    case 'freeBuild': {
      if (phase.t !== 'action' || phase.done || space.kind !== 'freeBuild') return fail(bi('Aquí no se construye gratis', 'There\'s no free building here'));
      const h = G.hotels[action.hotel];
      if (h.owner !== actor) return fail(bi('Ese terreno no es tuyo', 'That land isn\'t yours'));
      if (h.boughtTurn === G.turn) return fail(bi('Has comprado ese terreno en este turno', 'You bought that land this turn'));
      const name = HOTELS[action.hotel].name;
      if (!isComplete(G, action.hotel)) {
        h.built++;
        log(G, bi('{who} construye gratis un edificio en el {hotel}.', '{who} builds a free building at the {hotel}.', { who: me.name, hotel: name }));
        fx(G, { t: 'build' });
        G.notice = { text: bi('{who} construye un edificio gratis', '{who} builds a free building', { who: me.name }), sub: bi('en el {hotel}', 'at the {hotel}', { hotel: name }), tone: 'good' };
      } else if (!h.facilities) {
        h.facilities = true;
        log(G, bi('{who} construye gratis la zona recreativa del {hotel}.', '{who} builds the {hotel} leisure area for free.', { who: me.name, hotel: name }));
        fx(G, { t: 'build' });
        G.notice = { text: bi('{who} construye gratis la zona recreativa', '{who} builds the leisure area for free', { who: me.name }), sub: bi('en el {hotel}', 'at the {hotel}', { hotel: name }), tone: 'good' };
      } else {
        return fail(bi('Ese hotel ya está terminado', 'That hotel is already finished'));
      }
      G.phase = { t: 'action', done: true };
      break;
    }

    case 'buyFacilities': {
      if (phase.t !== 'action') return fail(bi('Ahora no se puede construir', 'You can\'t build now'));
      const h = G.hotels[action.hotel];
      const def = HOTELS[action.hotel];
      if (h.owner !== actor) return fail(bi('Ese hotel no es tuyo', 'That hotel isn\'t yours'));
      if (!isComplete(G, action.hotel) || h.facilities) return fail(bi('La zona recreativa se construye con el hotel completo', 'The leisure area needs the hotel to be complete'));
      if (me.cash < def.facilities) return fail(bi('No tienes dinero suficiente', 'You don\'t have enough money'));
      const facNotes = chosenNotes(G, actor, def.facilities, action.notes);
      if (facNotes === false) return fail(bi('Esos billetes no llegan', "Those banknotes aren't enough"));
      transfer(G, actor, null, def.facilities, undefined, facNotes);
      h.facilities = true;
      const facP = { who: me.name, hotel: def.name, price: { m: def.facilities } };
      log(G, bi('{who} construye la zona recreativa del {hotel} por {price}.', '{who} builds the {hotel} leisure area for {price}.', facP));
      fx(G, { t: 'build' });
      G.notice = { text: bi('{who} construye la zona recreativa', '{who} builds the leisure area', facP), sub: bi('en el {hotel} por {price}', 'at the {hotel} for {price}', facP), tone: 'good' };
      break;
    }

    case 'endTurn': {
      if (phase.t !== 'action') return fail(bi('Todavía no puedes terminar el turno', 'You can\'t end your turn yet'));
      endTurn(G);
      break;
    }

    case 'pay': {
      if (phase.t !== 'pay') return fail(bi('Ahora no hay nada que pagar', 'There is nothing to pay now'));
      const notes = chosenNotes(G, actor, phase.debt.amount, action.notes);
      if (notes === false) return fail(bi('Esos billetes no llegan', "Those banknotes aren't enough"));
      settle(G, phase.debt, notes);
      G.phase = phase.resume;
      break;
    }

    case 'giveChange': {
      if (phase.t !== 'change') return fail(bi('Ahora no hay cambio que dar', 'There is no change to give now'));
      const wallet = G.players[actor].notes;
      let notes: Notes | null;
      if (action.notes) {
        const full = { ...emptyNotes(), ...action.notes };
        if (DENOMS.some((d) => full[d] > wallet[d]) || total(full) !== phase.amount) return fail(bi('El cambio tiene que ser justo', 'The change must be exact'));
        notes = full;
      } else {
        notes = exact(wallet, phase.amount);
      }
      if (!notes) return fail(bi('No tienes ese cambio', "You don't have that change"));
      const giver = G.players[actor], back = G.players[phase.to];
      giver.notes = subNotes(giver.notes, notes);
      back.notes = addNotes(back.notes, notes);
      giver.cash = total(giver.notes);
      back.cash = total(back.notes);
      fx(G, { t: 'money', from: actor, to: phase.to, amount: phase.amount, isChange: true });
      G.phase = phase.resume;
      break;
    }

    case 'auction': {
      if (phase.t !== 'debt') return fail(bi('No hay deudas pendientes', 'There are no pending debts'));
      const h = G.hotels[action.hotel];
      if (h.owner !== actor) return fail(bi('Ese hotel no es tuyo', 'That hotel isn\'t yours'));
      const others = activeOrderAfter(G, actor);
      log(G, bi('{who} subasta el {hotel}.', '{who} auctions the {hotel}.', { who: me.name, hotel: HOTELS[action.hotel].name }));
      fx(G, { t: 'gavel' });
      G.phase = {
        t: 'auction', debt: phase.debt, hotel: action.hotel, seller: actor,
        bid: 0, bidder: null, active: others, turn: 0,
      };
      break;
    }

    case 'bid': {
      if (phase.t !== 'auction') return fail(bi('No hay subasta', 'There is no auction'));
      const min = phase.bid + BID_STEP;
      if (!Number.isInteger(action.amount) || action.amount < min || action.amount % BID_STEP) {
        return fail(bi('La puja mínima es {price}, de {step} en {step}', 'The minimum bid is {price}, in steps of {step}', { price: { m: min }, step: BID_STEP }));
      }
      if (action.amount > me.cash) return fail(bi('No tienes tanto dinero', 'You don\'t have that much money'));
      phase.bid = action.amount;
      phase.bidder = actor;
      log(G, bi('{who} puja {price}.', '{who} bids {price}.', { who: me.name, price: { m: action.amount } }));
      fx(G, { t: 'bid' });
      advanceAuction(G, phase, false);
      break;
    }

    case 'pass': {
      if (phase.t !== 'auction') return fail(bi('No hay subasta', 'There is no auction'));
      log(G, bi('{who} pasa.', '{who} passes.', { who: me.name }));
      advanceAuction(G, phase, true);
      break;
    }

    default:
      return fail(bi('Acción desconocida', 'Unknown action'));
  }

  // Reglamento: sin dinero, sin hoteles y sin terrenos, el jugador queda fuera
  // (p. ej. tras pagar justo todo lo que le quedaba, o vender su último hotel).
  // (Quien espera un cambio aún no está sin dinero: se le debe.)
  const waiting = owedChange.get(G)?.to;
  for (const p of G.players) {
    if (G.phase.t === 'over') break;
    if (!p.out && p.cash === 0 && p.id !== waiting && ownedHotels(G, p.id).length === 0) bankrupt(G, p.id);
  }

  // Quien cobró de más da el cambio antes de seguir (si la partida no ha terminado; si ha
  // terminado, se le da ya).
  const owed = owedChange.get(G);
  if (owed) {
    owedChange.delete(G);
    // (Si en esta misma jugada ha vuelto a gastar lo cobrado y ya no tiene el cambio justo,
    // cambia la banca, como en la mesa.)
    const canGive = !!exact(G.players[owed.by].notes, owed.amount);
    if (G.phase.t === 'over' || G.players[owed.by].out || G.players[owed.to].out || !canGive) {
      giveChangeNow(G, owed.by, owed.to, owed.amount);
    } else {
      G.phase = { t: 'change', by: owed.by, to: owed.to, amount: owed.amount, resume: G.phase };
    }
  }

  // (Solo los campos conocidos: la jugada llega de la red y se reenvía a todos.)
  const keep: Record<string, unknown> = Object.fromEntries((['type', 'hotel', 'space', 'count', 'amount'] as const).filter((k) => k in action).map((k) => [k, (action as Record<string, unknown>)[k]]));
  // Los billetes elegidos (pago a mano): los demás ven a su puntero entregarlos.
  const notes = (action as { notes?: Notes }).notes;
  if (notes) keep.notes = { ...emptyNotes(), ...notes };
  G.last = { by: actor, action: keep as Action };
  return { ok: true, state: G };
}

// ---------------------------------------------------------------------------
// Flujo interno

function fx(G: GameState, e: Fx) {
  G.fx.push(e);
}

function log(G: GameState, msg: string) {
  G.log.push(msg);
  if (G.log.length > 200) G.log.splice(0, G.log.length - 200);
}

/**
 * Casilla en la que acabaría `player` al sacar `steps`, sin mover nada: avanza esas casillas
 * y, si la de llegada está ocupada por otro, sigue hasta la siguiente libre (como move()).
 */
export function landingSpace(G: GameState, player: number, steps: number): number {
  let pos = G.players[player].pos;
  for (let i = 0; i < steps; i++) pos = nextSpace(pos);
  const occupied = (i: number) => G.players.some((p) => !p.out && p.id !== player && p.pos === i);
  let guard = 0;
  while (occupied(pos) && guard++ < LAP) pos = nextSpace(pos);
  return pos;
}

function move(G: GameState, steps: number) {
  const me = G.players[G.current];
  let pos = me.pos;
  let crossedTownHall = false;
  let stepsTaken = 0;
  const step = () => {
    const from = pos;
    pos = nextSpace(pos);
    stepsTaken++;
    if (from === BANK_AFTER) {
      if (bankBonusActive(G)) {
        transfer(G, null, me.id, BANK_BONUS);
        G.stats.bankBonus[me.id] += BANK_BONUS;
        fx(G, { t: 'bank', step: stepsTaken });
        G.notice = { text: bi('{who} cobra {price} en el Banco', '{who} collects {price} at the Bank', { who: me.name, price: { m: BANK_BONUS } }), tone: 'good' };
        log(G, bi('{who} pasa por el Banco y cobra {price}.', '{who} passes the Bank and collects {price}.', { who: me.name, price: { m: BANK_BONUS } }));
      }
    }
    if (from === TOWN_HALL_AFTER) crossedTownHall = true;
  };
  for (let i = 0; i < steps; i++) step();
  // No se comparte casilla: si está ocupada, se avanza a la siguiente libre.
  const occupied = (i: number) => G.players.some((p) => !p.out && p.id !== me.id && p.pos === i);
  let guard = 0;
  while (occupied(pos) && guard++ < LAP) step();
  me.pos = pos;

  if (crossedTownHall) {
    const hotels = ownedHotels(G, me.id).filter(
      (h) => G.hotels[h].built > 0 && freeEntranceSpaces(G, h).length > 0,
    );
    if (hotels.length) {
      log(G, bi('{who} pasa por el Ayuntamiento: puede comprar entradas.', '{who} passes the Town Hall and may buy entrances.', { who: me.name }));
      G.phase = { t: 'townHall', hotels };
      return;
    }
  }
  land(G);
}

/** Resuelve la casilla donde ha caído el jugador del turno. */
function land(G: GameState) {
  const me = G.players[G.current];
  const hotel = G.entrances[me.pos];
  if (hotel) {
    const owner = G.hotels[hotel].owner;
    if (owner !== null && owner !== me.id && G.hotels[hotel].built > 0) {
      G.phase = { t: 'stay', hotel, owner };
      return;
    }
  }
  G.phase = { t: 'action', done: false };
}

/** Cobra una deuda; si no hay efectivo, abre la fase de deuda (subastas). */
function pay(G: GameState, debt: Debt, resume: Phase, hold = false) {
  // (Si aún debe un cambio de esta jugada, primero lo da: si no, su dinero parecería más.)
  settleOwed(G, debt.debtor);
  const debtor = G.players[debt.debtor];
  if (debtor.cash >= debt.amount && hold) {
    // A mano: quien paga elige los billetes (jugada `pay`).
    G.phase = { t: 'pay', debt, resume };
    return;
  }
  if (debtor.cash >= debt.amount) {
    settle(G, debt);
    G.phase = resume;
    return;
  }
  if (debt.build) {
    // Con un permiso concedido hay que construir: se subasta hasta poder pagar.
    log(G, bi("{who} no tiene {price}: tiene que subastar un hotel.", "{who} doesn't have {price} and must auction a hotel.", { who: debtor.name, price: { m: debt.amount } }));
    fx(G, { t: 'debt' });
    G.phase = { t: 'debt', debt };
    return;
  }
  // Se paga lo que se pueda y el resto queda como deuda.
  const partial = debtor.cash;
  if (partial > 0) transfer(G, debt.debtor, debt.creditor, partial, debt.stay);
  const rest = { ...debt, amount: debt.amount - partial };
  if (ownedHotels(G, debt.debtor).length) {
    log(G, bi('{who} paga {paid} y aún debe {rest}: tiene que subastar un hotel.', '{who} pays {paid}, still owes {rest} and must auction a hotel.', { who: debtor.name, paid: { m: partial }, rest: { m: rest.amount } }));
    fx(G, { t: 'debt' });
    G.phase = { t: 'debt', debt: rest };
  } else {
    bankrupt(G, debt.debtor);
  }
}

function settle(G: GameState, debt: Debt, notes?: Notes) {
  transfer(G, debt.debtor, debt.creditor, debt.amount, debt.stay, notes);
  if (debt.build) G.hotels[debt.build.hotel].built += debt.build.count;
}

/**
 * Pago en billetes de `from` a `to` (null = la banca). Quien paga entrega los billetes
 * que menos se pasan (o los que ha elegido, `chosen`, ya comprobados); el que cobra
 * devuelve el cambio con sus billetes y, si no puede, la banca cambia (tiene billetes
 * ilimitados).
 */
/**
 * El cambio que debe dar quien cobra, pendiente al acabar la jugada (se convierte en la
 * fase «dar el cambio»). Uno por jugada: si hubiera otro, ese lo da al momento.
 */
const owedChange = new WeakMap<GameState, { by: number; to: number; amount: number }>();

/**
 * Da el cambio sin esperar: con los billetes justos de quien cobró, o, si no los tiene, la
 * banca cambia (él entrega lo que menos se pasa y la banca le devuelve la diferencia).
 */
function giveChangeNow(G: GameState, by: number, to: number, amount: number) {
  const giver = G.players[by], back = G.players[to];
  const notes = exact(giver.notes, amount);
  if (notes) {
    giver.notes = subNotes(giver.notes, notes);
  } else {
    const handed = choosePayment(giver.notes, amount);
    giver.notes = addNotes(subNotes(giver.notes, handed), breakdown(total(handed) - amount));
  }
  back.notes = addNotes(back.notes, notes ?? breakdown(amount));
  giver.cash = total(giver.notes);
  back.cash = total(back.notes);
  fx(G, { t: 'money', from: by, to, amount, isChange: true });
}

/** Si `who` debe un cambio pendiente de esta jugada, lo da ya (antes de pagar o arruinarse). */
function settleOwed(G: GameState, who: number) {
  const o = owedChange.get(G);
  if (!o || o.by !== who) return;
  owedChange.delete(G);
  giveChangeNow(G, o.by, o.to, o.amount);
}

function transfer(G: GameState, from: number | null, to: number | null, amount: number, stay?: HotelId, chosen?: Notes) {
  if (amount <= 0) return;
  // (Quien aún debe un cambio de esta jugada lo devuelve antes de volver a pagar.)
  if (from !== null) settleOwed(G, from);
  const flight: Extract<Fx, { t: 'money' }> = { t: 'money', from, to, amount };
  fx(G, flight);
  if (stay && from !== null && to !== null) {
    G.stats.stayPaid[from] += amount;
    G.stats.stayEarned[to] += amount;
    G.stats.hotelIncome[stay] = (G.stats.hotelIncome[stay] ?? 0) + amount;
  }
  if (from === null) {
    const rec = G.players[to!];
    rec.notes = addNotes(rec.notes, breakdown(amount));
    rec.cash = total(rec.notes);
    return;
  }
  const payer = G.players[from];
  const handed = chosen ?? choosePayment(payer.notes, amount);
  const paid = total(handed);
  if (paid < amount) throw new Error(`${payer.name} no tiene ${money(amount)}`);
  payer.notes = subNotes(payer.notes, handed);
  const change = paid - amount;
  if (change) { flight.handed = paid; flight.change = change; }
  if (to === null) {
    if (change) payer.notes = addNotes(payer.notes, breakdown(change));
  } else {
    const rec = G.players[to];
    const pot = addNotes(rec.notes, handed);
    const back = change ? exact(pot, change) : breakdown(0);
    if (back && change && !owedChange.has(G)) {
      // Como en la mesa: quien cobra se queda lo entregado y devuelve él el cambio (fase
      // «dar el cambio», al acabar la jugada). Mientras, el que pagó espera su cambio.
      rec.notes = pot;
      rec.cash = total(rec.notes);
      delete flight.change;
      owedChange.set(G, { by: to, to: from, amount: change });
      payer.cash = total(payer.notes);
      return;
    }
    if (back) {
      rec.notes = subNotes(pot, back);
      payer.notes = addNotes(payer.notes, back);
    } else {
      // Nadie tiene el cambio justo: la banca cambia los billetes.
      if (change) flight.bankChange = true;
      rec.notes = addNotes(rec.notes, breakdown(amount));
      payer.notes = addNotes(payer.notes, breakdown(change));
    }
    rec.cash = total(rec.notes);
  }
  payer.cash = total(payer.notes);
}

/** Jugadores activos (excepto `seller`) empezando por el siguiente en el orden de juego. */
function activeOrderAfter(G: GameState, seller: number): number[] {
  const n = G.players.length;
  const order: number[] = [];
  for (let k = 1; k < n; k++) {
    const p = G.players[(seller + k) % n];
    if (!p.out) order.push(p.id);
  }
  return order;
}

type AuctionPhase = Extract<Phase, { t: 'auction' }>;

function advanceAuction(G: GameState, a: AuctionPhase, passed: boolean) {
  if (passed) {
    a.active.splice(a.turn, 1);
    if (a.turn >= a.active.length) a.turn = 0;
  } else {
    a.turn = (a.turn + 1) % a.active.length;
  }
  // Cuando solo queda el mejor postor (o nadie), se cierra la subasta.
  if (a.active.length === 0 || (a.active.length === 1 && a.active[0] === a.bidder)) {
    closeAuction(G, a);
    return;
  }
  // El mejor postor no puja contra sí mismo.
  if (a.active[a.turn] === a.bidder) a.turn = (a.turn + 1) % a.active.length;
}

function closeAuction(G: GameState, a: AuctionPhase) {
  const seller = G.players[a.seller];
  const h = G.hotels[a.hotel];
  const name = HOTELS[a.hotel].name;
  if (a.bidder !== null) {
    transfer(G, a.bidder, a.seller, a.bid);
    h.owner = a.bidder;
    h.boughtTurn = -1;
    const wonP = { who: G.players[a.bidder].name, hotel: name, price: { m: a.bid } };
    log(G, bi('{who} se queda el {hotel} por {price}.', '{who} wins the {hotel} for {price}.', wonP));
    fx(G, { t: 'gavel' });
    G.notice = { text: bi('{who} se queda el {hotel}', '{who} wins the {hotel}', wonP), sub: bi('por {price}', 'for {price}', wonP), tone: 'info' };
  } else {
    h.owner = null;
    h.built = 0;
    h.facilities = false;
    h.boughtTurn = -1;
    G.entrances = G.entrances.map((e) => (e === a.hotel ? null : e));
    log(G, bi('Nadie puja: el {hotel} se derriba y su terreno vuelve a la banca.', 'No bids: the {hotel} is demolished and its land goes back to the bank.', { hotel: name }));
    fx(G, { t: 'demolish' });
    G.notice = { text: bi('Nadie puja: se derriba el {hotel}', 'No bids: the {hotel} is demolished', { hotel: name }), sub: bi('su terreno vuelve a la banca', 'its land goes back to the bank'), tone: 'bad' };
  }

  const debt = a.debt;
  // (Antes de mirar si le llega para la deuda, el vendedor da el cambio que deba al ganador.)
  settleOwed(G, a.seller);
  const done: Phase = { t: 'action', done: true };
  if (debt.build) {
    if (debt.build.hotel === a.hotel) {
      log(G, bi('{who} ha vendido el solar del permiso: ya no paga la obra.', '{who} sold the land of the permit, so the building is no longer paid for.', { who: seller.name }));
      G.phase = done;
      return;
    }
    if (seller.cash >= debt.amount) {
      settle(G, debt);
      G.phase = done;
    } else {
      G.phase = { t: 'debt', debt };
    }
    return;
  }
  pay(G, debt, { t: 'action', done: false });
}

function bankrupt(G: GameState, player: number) {
  settleOwed(G, player);
  const p = G.players[player];
  p.out = true;
  p.cash = 0;
  p.notes = emptyNotes();
  log(G, bi('{who} se arruina y queda fuera de la partida.', '{who} goes bankrupt and is out of the game.', { who: p.name }));
  fx(G, { t: 'bankrupt' });
  G.stats.outOrder.push(player);
  const alive = activePlayers(G);
  if (alive.length === 1) {
    G.phase = { t: 'over', winner: alive[0].id };
    G.endedAt = Date.now();
    snapshotWorth(G);
    log(G, bi('¡{who} gana la partida!', '{who} wins the game!', { who: alive[0].name }));
    fx(G, { t: 'win' });
    return;
  }
  if (player === G.current) {
    G.extraTurn = false;
    endTurn(G);
  }
}

/** Una tirada de la tirada inicial. */
function orderRoll(G: GameState, phase: Extract<Phase, { t: 'order' }>, actor: number, rng: Rng) {
  const me = G.players[actor];
  const value = die(rng);
  G.lastRoll = { kind: 'order', value, by: actor };
  G.rollSeq++;
  phase.rolls[actor] = value;
  log(G, bi('{who} saca un {n} en la tirada inicial.', '{who} rolls a {n} in the starting roll.', { who: me.name, n: value }));
  phase.next++;
  if (phase.next < phase.contenders.length) {
    G.current = phase.contenders[phase.next];
    G.notice = { text: bi('{who} saca un {n}', '{who} rolls a {n}', { who: me.name, n: value }), sub: bi('ahora tira {who}', 'now {who} rolls', { who: G.players[G.current].name }), tone: 'info' };
    return;
  }
  // Han tirado todos: ¿hay un ganador claro?
  const best = Math.max(...phase.contenders.map((i) => phase.rolls[i]!));
  const tied = phase.contenders.filter((i) => phase.rolls[i] === best);
  if (tied.length === 1) {
    const w = G.players[tied[0]];
    G.current = w.id;
    G.phase = { t: 'roll' };
    log(G, bi('{who} saca la tirada más alta ({n}) y empieza la partida.', '{who} rolls highest ({n}) and starts the game.', { who: w.name, n: best }));
    G.notice = { text: bi('¡{who} empieza la partida!', '{who} starts the game!', { who: w.name }), sub: bi('con un {n}', 'with a {n}', { n: best }), tone: 'good' };
    return;
  }
  const tieP = { n: best, who: { l: tied.map((i) => G.players[i].name) } };
  log(G, bi('Empate a {n} entre {who}: vuelven a tirar.', 'Tie at {n} between {who}: they roll again.', tieP));
  G.notice = { text: bi('Empate a {n}', 'Tie at {n}', tieP), sub: bi('vuelven a tirar {who}', '{who} roll again', tieP), tone: 'warn' };
  for (const i of tied) phase.rolls[i] = null;
  phase.contenders = tied;
  phase.next = 0;
  G.current = tied[0];
}

function endTurn(G: GameState) {
  snapshotWorth(G);
  G.turn++;
  if (G.extraTurn && !G.players[G.current].out) {
    G.extraTurn = false;
    log(G, bi('{who} sacó un 6 y vuelve a tirar.', '{who} rolled a 6 and goes again.', { who: G.players[G.current].name }));
  } else {
    G.extraTurn = false;
    const n = G.players.length;
    let next = G.current;
    do next = (next + 1) % n; while (G.players[next].out);
    G.current = next;
  }
  G.phase = { t: 'roll' };
}
