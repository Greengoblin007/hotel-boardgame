import { useEffect, useState } from 'react';
import { SPACES, spaceNumber } from '../game/board';
import {
  buildCost, freeEntranceSpaces, isComplete, landPrice, ownedHotels,
  type Action, type GameState, type Notice,
} from '../game/engine';
import { risksAhead } from '../game/danger';
import { HOTELS, type HotelId } from '../game/hotels';
import { fmt, logoImage, ink, isLight } from './assets';
import { L, tr } from './i18n';
import { Named } from './Named';

export interface EntrancePick {
  hotel: HotelId;
  spaces: number[];
}

interface Props {
  state: GameState;
  /** Jugador que debe actuar ahora. */
  actor: number | null;
  /** ¿Puede este cliente actuar? (en local, siempre). */
  canAct: boolean;
  /** Juega un rival: se ve su panel (solo de mirar), que pulsa su puntero fantasma. */
  spectate?: boolean;
  /** El dado rueda o el coche avanza: todavía no se muestran los botones. */
  settling?: boolean;
  /** Volver a abrir la pantalla de resultados al terminar. */
  onShowResults?: () => void;
  act: (a: Action) => void;
  pick: EntrancePick | null;
  setPick: (p: EntrancePick | null) => void;
  /** Hotel y nº de edificios elegidos para el permiso de obra (se tira pulsando el dado). */
  onBuildPick?: (p: BuildPick | null) => void;
  /** Tirar el dado de permisos con lo elegido (también pulsando el dado); undefined si ahora no se puede. */
  onBuildRoll?: () => void;
  /** Tirar el dado numérico (lo mismo que pulsarlo); undefined si ahora no se puede. */
  onDiceRoll?: () => void;
  /** Le toca, pero antes tiene que colocar sus edificios en el tablero (la partida espera). */
  placing?: boolean;
}

const SPACE_NAMES = () => ({
  start: tr('Aparcamiento', 'Car park'),
  arrow: tr('Salida', 'Start'),
  buy: tr('Compra de terreno', 'Buy land'),
  build: tr('Permiso de obra', 'Building permit'),
  freeEntrance: tr('Entrada gratis', 'Free entrance'),
  freeBuild: tr('Construye una fase gratis', 'Build one phase for free'),
});

export function ActionPanel({ state, actor, canAct, spectate = false, settling, act: realAct, pick, setPick, onShowResults, onBuildPick, onBuildRoll, onDiceRoll, placing = false }: Props) {
  const phase = state.phase;
  // El ganador no se anuncia hasta que caiga el dado de la última jugada.
  if (phase.t === 'over' && !settling) {
    return (
      <div className="panel action-panel">
        <p className="notice tone-good"><span>🏆 {tr('¡{who} gana!', '{who} wins!', { who: state.players[phase.winner].name })}</span></p>
        <div className="primary"><button className="big must" onClick={onShowResults}>{tr('Ver resultados', 'See results')}</button></div>
      </div>
    );
  }
  const who = actor === null ? null : state.players[actor];
  const me = state.players[state.current];
  const space = SPACES[me.pos];

  if (settling) {
    const moving = state.lastRoll?.kind === 'move';
    // Quien ha tirado (en la tirada inicial el turno ya ha pasado al siguiente).
    const roller = state.lastRoll ? state.players[state.lastRoll.by] : who;
    return (
      <div className="panel action-panel waiting">
        <p className="notice" style={{ color: ink(roller?.color) }}><b>{roller?.name}</b> {moving ? tr('avanza…', 'moves…') : tr('tira el dado…', 'rolls…')}</p>
      </div>
    );
  }

  // Tiene que colocar sus edificios antes de seguir: se le dice (no «Esperando a…»).
  if (placing && who) {
    return (
      <div className="panel action-panel waiting" style={{ '--pc-ink': ink(who.color) } as React.CSSProperties}>
        <p className="notice"><Named players={state.players} text={tr('{who}, coloca tus edificios en el tablero para seguir.', '{who}, place your buildings on the board to go on.', { who: who.name })} />
          <small>{tr('Arrástralos hasta su sitio (o tócalo).', 'Drag them to their spot (or tap it).')}</small></p>
      </div>
    );
  }

  if (!canAct && !spectate) {
    return (
      <div className="panel action-panel waiting">
        <p className="notice">{tr('Esperando a', 'Waiting for')} <b style={{ color: ink(who?.color) }}>{who?.name}</b>…</p>
        <Situation state={state} />
        {phase.t === 'order' && <OrderBoard state={state} />}
      </div>
    );
  }

  // Del rival solo se mira: sus clics los hace su puntero y la jugada llega del servidor (o de la IA).
  const act = spectate ? () => {} : realAct;
  return (
    <div className={`panel action-panel${isLight(who?.color) ? ' light-pc' : ''}${spectate ? ' spectating' : ''}`} style={{ '--pc': who?.color, '--pc-ink': ink(who?.color) } as React.CSSProperties}
      {...(spectate ? { inert: '' } : {})}>
      <h3>
        <span className="dot" style={{ background: who?.color }} /> <span style={{ color: ink(who?.color) }}>{who?.name}</span>
        {spectate && <em className="spect-tag">{tr('en directo', 'live')}</em>}
        {phase.t !== 'auction' && phase.t !== 'roll' && phase.t !== 'order' && <small> · {tr('casilla', 'space')} {spaceNumber(me.pos)}: {SPACE_NAMES()[space.kind]}</small>}
      </h3>
      <Situation state={state} />
      {phase.t === 'order' && (
        <>
          {state.notice ? <NoticeView notice={state.notice} big={false} players={state.players} /> : <p className="info">{tr('Tirada inicial: empieza quien saque más.', 'Starting roll: the highest roll goes first.')}</p>}
          <OrderBoard state={state} />
          <RollButton onRoll={onDiceRoll} />
        </>
      )}
      {phase.t === 'roll' && (
        <>
          {state.notice
            ? <NoticeView notice={state.notice} big players={state.players} />
            : <p className="notice"><Named players={state.players} text={tr('{who}, tira el dado para avanzar.', '{who}, roll the die to move.', { who: me.name })} /><small>{tr('Con un 6 se repite turno.', 'A 6 means another turn.')}</small></p>}
          <DangerLine state={state} />
          <RollButton onRoll={onDiceRoll} />
        </>
      )}
      {phase.t === 'stay' && (
        <>
          <p className="notice"><Named players={state.players} text={tr('{who} se aloja en el {hotel} de {owner}.', "{who} is staying at {owner}'s {hotel}.", { who: me.name, hotel: HOTELS[phase.hotel].name, owner: state.players[phase.owner].name })} /><small>{tr('Tira para saber cuántas noches.', 'Roll to see how many nights.')}</small></p>
          <RollButton onRoll={onDiceRoll} />
        </>
      )}
      {phase.t === 'townHall' && (
        <>
          {state.notice
            ? <NoticeView notice={state.notice} big={false} players={state.players} />
            : <p className="info"><Named players={state.players} text={tr('{who} pasa por el Ayuntamiento: una entrada por hotel.', '{who} passes the Town Hall: one entrance per hotel.', { who: me.name })} /></p>}
          <EntranceChooser state={state} hotels={phase.hotels} free={false} pick={pick} setPick={setPick} />
          <div className="primary"><button className="big secondary" data-ghost="skip" onClick={() => { setPick(null); act({ type: 'skip' }); }}>{tr('Seguir sin comprar más', 'Continue without buying')}</button></div>
        </>
      )}
      {phase.t === 'action' && <SpaceActions state={state} act={act} pick={pick} setPick={setPick} done={phase.done} onBuildPick={onBuildPick} onBuildRoll={spectate ? undefined : onBuildRoll} />}
      {phase.t === 'debt' && (
        <>
          <p className="info warn"><Named players={state.players} text={tr('{who} debe {price} y no le llega. Elige un hotel para subastarlo:', '{who} owes {price} and can\'t pay. Choose a hotel to auction:', { who: state.players[phase.debt.debtor].name, price: fmt(phase.debt.amount) })} /></p>
          <HotelGrid>
            {ownedHotels(state, phase.debt.debtor).map((h) => (
              <HotelButton key={h} hotel={h} ghost={`auction-${h}`} sub={tr('subastar', 'auction')} onClick={() => act({ type: 'auction', hotel: h })} />
            ))}
          </HotelGrid>
        </>
      )}
      {phase.t === 'pay' && (
        // Pago a mano: la bandeja de billetes está en el centro (PayTray); aquí, qué se paga.
        <>
          {state.notice && <NoticeView notice={state.notice} big={false} players={state.players} />}
          <p className="info">{spectate
            ? tr('{who} está eligiendo los billetes…', '{who} is choosing the banknotes…', { who: who?.name ?? '' })
            : tr('Elige los billetes y pulsa PAGAR.', 'Choose the banknotes and press PAY.')}</p>
        </>
      )}
      {phase.t === 'change' && (
        // Dar el cambio: quien cobró de más lo devuelve (su bandeja de billetes, en el centro).
        <p className="info"><Named players={state.players} text={spectate || !canAct
          ? tr('{who} devuelve {price} de cambio a {to}…', '{who} gives {price} change back to {to}…', { who: state.players[phase.by].name, price: fmt(phase.amount), to: state.players[phase.to].name })
          : tr('{to} ha pagado de más a {who}: hay que devolverle {price} de cambio.', '{to} overpaid {who}: give {price} change back.', { who: state.players[phase.by].name, to: state.players[phase.to].name, price: fmt(phase.amount) })} /></p>
      )}
      {phase.t === 'auction' && <p className="info">{tr('Puja en la ventana de la subasta, sobre el tablero.', 'Bid in the auction window on the board.')}</p>}
    </div>
  );
}

function Situation({ state }: { state: GameState }) {
  const p = state.phase;
  if (p.t === 'auction') {
    return (
      <p className="auction-info">
        {tr('Subasta del', 'Auction of the')} <b>{HOTELS[p.hotel].name}</b> {tr('de', 'by')} {state.players[p.seller].name}.{' '}
        {p.bidder === null ? tr('Aún no hay pujas.', 'No bids yet.') : <>{tr('Puja más alta', 'Highest bid')}: <b>{fmt(p.bid)}</b> ({state.players[p.bidder].name}).</>}
      </p>
    );
  }
  return null;
}

/**
 * Por qué no hay nada que construir en una casilla de obra (permiso o gratis): sin terrenos,
 * con todo ya construido (y, en la gratis, también la zona recreativa) o solo con terrenos
 * comprados en este turno, que aún no se pueden construir.
 */
function nothingToBuild(state: GameState, player: number, free: boolean): string {
  const mine = ownedHotels(state, player);
  const who = { who: state.players[player].name };
  if (mine.length === 0) return free ? tr('{who} no tiene terrenos donde construir.', '{who} has no land to build on.', who) : tr('{who} no tiene solares donde pedir permiso de obra.', '{who} has no plots to ask a building permit for.', who);
  const left = mine.filter((h) => !isComplete(state, h) || (free && !state.hotels[h].facilities));
  if (left.length === 0) return free
    ? tr('Los hoteles de {who} ya están completos, con su zona recreativa: no queda nada por construir.', "{who}'s hotels are complete, leisure areas included: there is nothing left to build.", who)
    : tr('Los hoteles de {who} ya están completos: no queda nada por construir.', "{who}'s hotels are complete: there is nothing left to build.", who);
  return tr('A {who} solo le queda construir en terrenos comprados en este turno: se podrá a partir del siguiente.', '{who} can only build on land bought this turn: it will be possible from the next one.', who);
}

function SpaceActions({ state, act, pick, setPick, done, onBuildPick, onBuildRoll }: { state: GameState; act: (a: Action) => void; pick: EntrancePick | null; setPick: (p: EntrancePick | null) => void; done: boolean; onBuildPick?: (p: BuildPick | null) => void; onBuildRoll?: () => void }) {
  const me = state.players[state.current];
  const space = SPACES[me.pos];
  const mine = ownedHotels(state, me.id);
  const buildable = mine.filter((h) => state.hotels[h].boughtTurn !== state.turn);
  // En la casilla de construir gratis, la zona recreativa ya se ofrece gratis: no repetirla de pago.
  const freeHere = !done && space.kind === 'freeBuild';
  const facilities = mine.filter((h) => isComplete(state, h) && !state.hotels[h].facilities && !(freeHere && buildable.includes(h)));
  // ¿Queda algo que hacer aparte de terminar el turno? Si no, «Terminar turno» late como los otros obligatorios.
  const canHere = !done && (
    space.kind === 'buy' ? [space.inner, space.outer].some((h) => { const pr = h ? landPrice(state, me.id, h) : null; return pr !== null && me.cash >= pr; })
    : space.kind === 'build' ? buildable.some((h) => !isComplete(state, h))
    : space.kind === 'freeBuild' ? buildable.some((h) => !isComplete(state, h) || !state.hotels[h].facilities)
    : space.kind === 'freeEntrance' ? mine.some((h) => state.hotels[h].built > 0)
    : false);
  // En el permiso de obra la zona recreativa sale después de pedirlo; si no hay nada que pedir, ya.
  const permitDone = done || space.kind !== 'build' || !buildable.some((h) => !isComplete(state, h));
  const canFacilities = permitDone && facilities.some((h) => me.cash >= HOTELS[h].facilities);
  const onlyEnd = !canHere && !canFacilities;

  return (
    <>
      {/* Resultado de la jugada: en grande si ya no queda nada por hacer en la casilla.
          En el permiso de obra no cabe la franja (el dinero ya se ve en la ficha). */}
      {(done || space.kind !== 'build') && <NoticeView notice={state.notice} big={done} players={state.players} />}
      {/* Jugada hecha sin aviso (p. ej. saltarse la entrada gratis): que el panel no quede vacío. */}
      {done && !state.notice && <p className="notice"><Named players={state.players} text={tr('{who} ya ha hecho su jugada en esta casilla.', '{who} has already played this space.', { who: me.name })} /><small>{tr('Termina el turno cuando quieras.', 'End your turn whenever you like.')}</small></p>}
      {!done && space.kind === 'buy' && (
        <div className="choices grow">
          {[space.inner, space.outer].map((h) => {
            if (!h) return null;
            const price = landPrice(state, me.id, h);
            if (price === null) return null;
            const forced = state.hotels[h].owner !== null;
            return (
              <button key={h} className="cta" data-ghost={`buy-${h}`} disabled={me.cash < price} onClick={() => act({ type: 'buyLand', hotel: h })}>
                <span className="cta-body">
                <img src={logoImage(h)} alt="" />
                <span className="cta-text">{me.cash < price ? tr('Te faltan {price}', 'You\'re {price} short', { price: fmt(price - me.cash) }) : forced ? tr('Compra forzosa', 'Forced purchase') : tr('Comprar terreno', 'Buy land')}</span>
                <span className="cta-price">{fmt(price)}</span>
                </span>
              </button>
            );
          })}
          {[space.inner, space.outer].every((h) => !h || landPrice(state, me.id, h) === null) && <p className="notice">{tr('No hay terrenos a la venta aquí.', 'No land for sale here.')}</p>}
        </div>
      )}
      {!done && space.kind === 'build' && <BuildRequest state={state} hotels={buildable} onPick={onBuildPick} onRoll={onBuildRoll} />}
      {!done && space.kind === 'freeBuild' && (
        <>
          <HotelGrid>
            {buildable.filter((h) => !isComplete(state, h) || !state.hotels[h].facilities).map((h) => (
              <HotelButton key={h} hotel={h} ghost={`free-${h}`} onClick={() => act({ type: 'freeBuild', hotel: h })}
                sub={isComplete(state, h) ? tr('zona recreativa', 'leisure area') : state.hotels[h].built === 0 ? tr('edificio principal', 'main building') : tr('ampliación', 'extension')} />
            ))}
          </HotelGrid>
          {!buildable.some((h) => !isComplete(state, h) || !state.hotels[h].facilities) && <p className="notice"><Named players={state.players} text={nothingToBuild(state, me.id, true)} /></p>}
        </>
      )}
      {/* La Salida (la flecha) no tiene acción: se dice, para que el panel no quede vacío. */}
      {!done && space.kind === 'arrow' && (
        <p className="notice">{tr('Casilla de Salida: aquí no hay nada que hacer.', 'Start space: there is nothing to do here.')}<small>{state.extraTurn ? tr('Termina el turno: con el 6, vuelves a tirar.', 'End your turn: with the 6, you roll again.') : tr('Termina el turno para que siga el siguiente jugador.', 'End your turn so the next player can go.')}</small></p>
      )}
      {!done && space.kind === 'freeEntrance' && (
        <EntranceChooser state={state} hotels={mine.filter((h) => state.hotels[h].built > 0)} free pick={pick} setPick={setPick} />
      )}
      {/* En el permiso de obra, la zona recreativa se ofrece después de pedir el permiso
          (sigue siendo el mismo turno); así las fichas de hotel tienen todo el sitio. */}
      {facilities.length > 0 && permitDone && (
        <HotelGrid>
          {facilities.map((h) => (
            <HotelButton key={h} hotel={h} ghost={`fac-${h}`} disabled={me.cash < HOTELS[h].facilities} onClick={() => act({ type: 'buyFacilities', hotel: h })}
              sub={me.cash < HOTELS[h].facilities ? tr('zona recreativa · te faltan {price}', 'leisure area · {price} short', { price: fmt(HOTELS[h].facilities - me.cash) }) : `${tr('zona recreativa', 'leisure area')} · ${fmt(HOTELS[h].facilities)}`} title={me.cash < HOTELS[h].facilities ? tr('No te llega: te faltan {price}', 'Not enough money: you\'re {price} short', { price: fmt(HOTELS[h].facilities - me.cash) }) : tr('Comprar la zona recreativa del {who}', 'Buy the {who} leisure area', { who: HOTELS[h].name })} />
          ))}
        </HotelGrid>
      )}
      <div className="primary">
        <button className={`big${onlyEnd ? ' must' : ' secondary'}`} data-ghost="end" onClick={() => { setPick(null); act({ type: 'endTurn' }); }}>
          {tr('Terminar turno', 'End turn')}{state.extraTurn ? tr(' (vuelves a tirar)', ' (you roll again)') : ''}
        </button>
      </div>
    </>
  );
}

/** Lo elegido para el permiso de obra; se tira pulsando el dado de permisos. */
export type BuildPick = { hotel: HotelId; count: number };

// La obra también se elige en el tablero (modo pausado: tocando los solares, BoardView).
const boardPickSubs = new Set<(p: BuildPick) => void>();
export function pickBuildOnBoard(p: BuildPick) { boardPickSubs.forEach((f) => f(p)); }

/** «Tirar dado»: la otra forma de tirar, además de pulsar el propio dado. */
function RollButton({ onRoll }: { onRoll?: () => void }) {
  return (
    <div className="primary roll-btn">
      <button className="big must" onClick={onRoll} disabled={!onRoll} data-ghost="roll">🎲 {tr('Tirar dado', 'Roll the die')}</button>
    </div>
  );
}

function BuildRequest({ state, hotels, onPick, onRoll }: { state: GameState; hotels: HotelId[]; onPick?: (p: BuildPick | null) => void; onRoll?: () => void }) {
  const open = hotels.filter((h) => !isComplete(state, h));
  const [hotel, setHotel] = useState<HotelId | null>(open[0] ?? null);
  const [count, setCount] = useState(1);
  useEffect(() => { if (!hotel || !open.includes(hotel)) setHotel(open[0] ?? null); }, [open.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = (p: BuildPick) => { setHotel(p.hotel); setCount(p.count); };
    boardPickSubs.add(f);
    return () => { boardPickSubs.delete(f); };
  }, []);
  // (Los hooks, antes de salir por «no hay nada que construir»: si no, al quedarse sin nada
  // con el cuadro abierto, React se rompía por tener menos hooks que en el pintado anterior.)
  const pickable = hotel !== null && open.includes(hotel) ? hotel : null;
  const built = pickable ? state.hotels[pickable].built : 0;
  const left = pickable ? HOTELS[pickable].buildings.length - built : 0;
  const n = Math.min(count, left);
  useEffect(() => { onPick?.(pickable ? { hotel: pickable, count: n } : null); }, [pickable, n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPick?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pickable) return <p className="notice"><Named players={state.players} text={nothingToBuild(state, state.current, false)} /></p>;
  const cost = buildCost(pickable, built, n);
  const cash = state.players[state.current].cash;
  // Sin dinero no se impide pedir el permiso (es la regla), pero se avisa: si lo conceden
  // y no te llega, tienes que subastar un hotel para pagarlo.
  const risk = cash < cost ? 'short' : cash < cost * 2 ? 'double' : null;
  return (
    <div className="build-box">
      {/* El hotel se elige pulsando su ficha. */}
      <HotelGrid>
        {open.map((h) => {
          const b = state.hotels[h].built;
          const total = HOTELS[h].buildings.length;
          return (
            <HotelButton key={h} hotel={h} ghost={`hotel-${h}`} selected={h === pickable} onClick={() => { setHotel(h); setCount(1); }}
              sub={b === 0 ? `${tr('solar', 'plot')} · 0/${total}` : `${b}/${total} ${tr('edificios', 'buildings')}`} />
          );
        })}
      </HotelGrid>
      <div className="row build-row">
        <button className="step" disabled={n <= 1} onClick={() => setCount(Math.max(1, n - 1))} title={tr('Un edificio menos', 'One building less')}>−</button>
        {/* Pide el permiso (tira el dado de permisos, como pulsar el dado que late), con lo que se
            pide y su precio. Antes era solo un rótulo con pinta de botón y la gente lo pulsaba. */}
        <button className={`build-sum${risk ? ` risk-${risk}` : ''}`} onClick={onRoll} disabled={!onRoll} data-ghost="permit"
          title={tr('Dado de permisos: verde pagas · H gratis · 2 pagas el doble ({price}) · rojo denegado', 'Permit die: green you pay · H free · 2 double price ({price}) · red denied', { price: fmt(cost * 2) })}>
          <span>🎲 {tr('Pedir permiso', 'Ask for the permit')}: {n} {n === 1 ? tr('edificio', 'building') : tr('edificios', 'buildings')}</span>
          {/* El precio y, a modo informativo, lo que costaría si el dado de permisos saca el «2». */}
          {risk === 'short'
            ? <small className="double-cost">⚠️ <b>{fmt(cost)}</b> · {tr('te faltan {price}', '{price} short', { price: fmt(cost - cash) })}</small>
            : <small className="double-cost" title={tr('Lo que pagarías si el dado de permisos saca el 2', 'What you would pay if the permit die rolls 2')}><b>{fmt(cost)}</b> · {tr('doble', 'double')} {fmt(cost * 2)}{risk === 'double' ? ' ⚠️' : ''}</small>}
        </button>
        <button className="step" data-ghost="plus" disabled={n >= left} onClick={() => setCount(Math.min(left, n + 1))} title={tr('Un edificio más', 'One more building')}>+</button>
      </div>
      {risk && (
        <p className={`build-warn ${risk}`} role="status">
          {risk === 'short'
            ? tr('No te llega: si te conceden el permiso, tendrás que subastar un hotel para pagarlo.', "Not enough money: if the permit is granted, you'll have to auction a hotel to pay.")
            : tr('Si el dado saca el 2 pagas el doble ({price}) y no te llega: tendrías que subastar un hotel.', 'If the die rolls 2 you pay double ({price}) and can\'t afford it: you\'d have to auction a hotel.', { price: fmt(cost * 2) })}
        </p>
      )}
    </div>
  );
}

function EntranceChooser({ state, hotels, free, pick, setPick }: { state: GameState; hotels: HotelId[]; free: boolean; pick: EntrancePick | null; setPick: (p: EntrancePick | null) => void }) {
  const me = state.players[state.current];
  const usable = hotels.filter((h) => freeEntranceSpaces(state, h).length > 0);
  if (usable.length === 0) {
    // El motivo de verdad: sin hoteles construidos (la entrada necesita uno) o sin hueco libre.
    const built = ownedHotels(state, me.id).some((h) => state.hotels[h].built > 0);
    return <p className="notice"><Named players={state.players} text={built
      ? tr('{who} no tiene hoteles con sitio para una entrada.', 'None of {who}\'s hotels has room for an entrance.', { who: me.name })
      : tr('{who} no tiene ningún hotel construido: las entradas solo se ponen en hoteles con edificios.', '{who} has no hotel built yet: entrances only go on hotels with buildings.', { who: me.name })} /></p>;
  }
  return (
    <>
      <p className="info">{pick ? tr('Arrastra la entrada a un hueco resaltado del tablero (o tócalo).', 'Drag the entrance to a highlighted slot on the board (or tap it).') : free ? tr('Elige el hotel de la entrada gratis:', 'Choose the hotel for the free entrance:') : tr('Elige el hotel de la entrada:', 'Choose the hotel for the entrance:')}</p>
      <HotelGrid>
        {usable.map((h) => {
          const cost = free ? 0 : HOTELS[h].entrance;
          return (
            <HotelButton key={h} hotel={h} ghost={`entrance-${h}`} selected={pick?.hotel === h} disabled={me.cash < cost}
              onClick={() => setPick({ hotel: h, spaces: freeEntranceSpaces(state, h) })}
              title={me.cash < cost ? tr('No te llega: te faltan {price}', 'Not enough money: you\'re {price} short', { price: fmt(cost - me.cash) }) : undefined}
              sub={free ? tr('entrada gratis', 'free entrance') : me.cash < cost ? tr('te faltan {price}', '{price} short', { price: fmt(cost - me.cash) }) : `${tr('entrada', 'entrance')} · ${fmt(cost)}`} />
          );
        })}
      </HotelGrid>
    </>
  );
}

/**
 * Fichas de hotel que ocupan todo el espacio libre del panel, siempre centradas.
 * Rejilla de 2×cols medias columnas: cada ficha ocupa dos, y la primera de la última
 * fila (si está incompleta) se desplaza para que esa fila quede centrada. Una sola
 * ficha ocupa media fila, en medio.
 */
function HotelGrid({ children }: { children: React.ReactNode[] }) {
  const items = children.filter(Boolean);
  const n = items.length;
  if (n === 0) return null;
  const cols = n <= 1 ? 2 : n <= 5 ? n : 4; // 5 en una fila: en dos filas no caben logo y texto
  const rest = n % cols; // fichas en la última fila, si no está completa
  const firstOfLast = rest ? n - rest : -1;
  return (
    <div className="hotel-grid grow" style={{ gridTemplateColumns: `repeat(${cols * 2}, minmax(0, 1fr))`, '--grid-max': `${cols * 240 + (cols - 1) * 6}px` } as React.CSSProperties}>
      {items.map((child, i) => (
        <div key={i} className="hotel-cell" style={{ gridColumn: i === firstOfLast ? `${cols - rest + 1} / span 2` : 'span 2' }}>
          {child}
        </div>
      ))}
    </div>
  );
}

function HotelButton({ hotel, sub, onClick, disabled, selected, title, ghost }: { hotel: HotelId; sub: string; onClick: () => void; disabled?: boolean; selected?: boolean; title?: string; ghost?: string }) {
  return (
    <button data-ghost={ghost} className={`hotel-btn${selected ? ' selected' : ''}`} disabled={disabled} onClick={onClick} title={title ?? HOTELS[hotel].name}>
      <img src={logoImage(hotel)} alt={HOTELS[hotel].name} />
      <small>{sub}</small>
    </button>
  );
}

/** Resumen del peligro de la próxima tirada (los detalles, en el tablero). */
function DangerLine({ state }: { state: GameState }) {
  const { risks } = risksAhead(state, state.current);
  const who = state.players[state.current].name;
  if (!risks.length) return <p className="danger-line safe"><span><i className="dl-icon">✓</i> <Named players={state.players} text={tr('Ninguna entrada rival al alcance de {who}', 'No rival entrance within {who}\'s reach', { who })} /></span></p>;
  const worst = Math.max(...risks.map((r) => r.max));
  return (
    <p className="danger-line">
      <span><i className="dl-icon">⚠</i> <Named players={state.players} text={risks.length === 1
        ? tr('Una entrada rival si {who} saca un {n}', 'A rival entrance if {who} rolls a {n}', { who, n: risks[0].steps })
        : tr('{n} entradas rivales al alcance de {who} ({n2})', '{n} rival entrances within {who}\'s reach ({n2})', { who, n: risks.length, n2: risks.map((r) => r.steps).join(', ') })} /></span>
      <small>{tr('podría pagar hasta', 'could pay up to')} {fmt(worst)}</small>
    </p>
  );
}

/** Mensaje con el resultado de la última jugada (lo genera el motor). */
function NoticeView({ notice, big, players }: { notice?: Notice | null; big: boolean; players: { name: string; color: string }[] }) {
  if (!notice) return null;
  return (
    <p className={`${big ? 'notice' : 'info banner'} tone-${notice.tone}`}>
      <span><Named text={L(notice.text)} players={players} /></span>
      {notice.sub && <small><Named text={L(notice.sub)} players={players} /></small>}
    </p>
  );
}

/** Tirada inicial: lo que ha sacado cada jugador (y quién tira ahora). */
function OrderBoard({ state }: { state: GameState }) {
  const p = state.phase;
  if (p.t !== 'order') return null;
  return (
    <div className="order-board">
      {state.players.map((pl) => {
        const inGame = p.contenders.includes(pl.id);
        const now = inGame && p.contenders[p.next] === pl.id;
        const v = p.rolls[pl.id];
        return (
          <div key={pl.id} className={`order-roll${inGame ? '' : ' out'}${now ? ' now' : ''}`} style={{ '--pc': pl.color } as React.CSSProperties}>
            <span className="dot" style={{ background: pl.color }} />
            <span className="order-name" style={{ color: ink(pl.color) }}>{pl.name}</span>
            <b>{v ?? (now ? '🎲' : '–')}</b>
          </div>
        );
      })}
    </div>
  );
}
