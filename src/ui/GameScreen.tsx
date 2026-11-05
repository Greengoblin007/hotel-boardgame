import { useEffect, useMemo, useRef, useState } from 'react';
import { SPACES } from '../game/board';
import { actorToMove, isComplete, ownedHotels, type Action, type GameState } from '../game/engine';
import type { HotelId } from '../game/hotels';
import { ActionPanel, pickBuildOnBoard, type BuildPick, type EntrancePick } from './ActionPanel';
import { risksAhead } from '../game/danger';
import { AuctionStage } from './AuctionStage';
import { BoardView } from './BoardView';
import { CardPeek, usePeek } from './CardPeek';
import { DiceView, PermitDie } from './Dice3D';
import { HotelModal, LogPanel, PlayerCard } from './Panels';
import { LogDock, type ChatNote } from './LogDock';
import { PlacementLayer, usePendingPieces } from './Placement';
import { EntranceDrag } from './EntranceDrag';
import { PayTray, debtKind, payCost, useGhostPay, usePayByHand, type PayRequest } from './PayTray';
import { diceMs } from './timing';
import { RulesHelp } from './RulesHelp';
import { SoundToggle } from './SoundToggle';
import { useGameSounds } from './useGameSounds';
import { useSettledView } from './useSettledView';
import { Victory } from './Victory';
import { MoneyFlights } from './MoneyFlights';
import { HotelFlights } from './HotelFlights';
import { Tip } from './Tips';
import { usePinchZoom } from './usePinchZoom';
import { recordGame } from './history';
import { ReactionLayer } from './Reactions';
import type { VoiceUi } from '../net/useVoice';
import { ChatPanel, type ChatUi } from './ChatPanel';
import { botName, L, tr, useLang } from './i18n';
import { TURN_MS } from '../net/protocol';

import { ink } from './assets';
import { Icon } from './Icon';
import { GameClock } from './GameClock';
import { PHONE_PORTRAIT, useMedia } from './useMedia';
import { EventStamp, RuinStamp, SeatStamp, TurnStamp, stampBusyMs, type StampLine } from './TurnStamp';
import { cursorCss, GhostLayer, OwnCursor, useGhostReplay, useGhostRunner } from './Ghost';

/** Aviso de «te quedan N segundos» antes de que la IA juegue por ti (online). */
const HURRY_MS = 20_000;

interface Props {
  state: GameState;
  /** Jugador de este cliente; null en partida local (todos en la misma pantalla). */
  me: number | null;
  act: (a: Action) => void;
  error: string | null;
  /** Cambia con cada error nuevo (aunque se repita el texto). */
  errorId?: number;
  /** Online: hay conexión con el servidor (sin ella no se puede jugar). */
  connected?: boolean;
  header?: React.ReactNode;
  /** Chat de voz (solo online). */
  voice?: VoiceUi | null;
  /** Chat de texto temporal (solo online). */
  chat?: ChatUi;
  /** Asientos que juega la IA (solo online). */
  bots?: number[];
  /** Jugadores desconectados a los que la IA sustituye (solo online). */
  away?: number[];
  /** De los `away`, los que siguen conectados pero dejaron de mover a tiempo (solo online). */
  idle?: number[];
  /** Volver a jugar cuando la IA te sustituye por no mover a tiempo. */
  onBack?: () => void;
  /** Botones de la pantalla de victoria (revancha, salir). */
  endActions?: React.ReactNode;
}

// Tablero a la izquierda a toda la altura; a la derecha, el turno (dado y acciones),
// los jugadores con su dinero y pertenencias, y el registro. Sin scroll.
export function GameScreen({ state: rawState, me, act: rawAct, error, errorId = 0, connected = true, header, voice, chat, bots: extraBots = [], away = [], idle = [], onBack, endActions }: Props) {
  // Los robots se muestran con su nombre en el idioma actual (la partida guarda el de cuando se crearon).
  const lang = useLang();
  const localState = useMemo(
    () => ({ ...rawState, players: rawState.players.map((p) => ({ ...p, name: botName(p.name) })) }),
    [rawState, lang], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Las jugadas de los rivales (otra persona online o la IA) se ven hacer con su puntero.
  const replay = useGhostReplay(localState, (by) => (me === null ? !!localState.players[by]?.bot : by !== me));
  const state = replay.shown;
  const [hotel, setHotel] = useState<HotelId | null>(null);
  const [pick, setPick] = useState<EntrancePick | null>(null);
  const actor = actorToMove(state);
  const boardCol = useRef<HTMLElement>(null);
  const zoom = usePinchZoom(boardCol);
  // Asientos de la IA: los de la partida y los que la IA lleva mientras su jugador no está.
  const bots = [...new Set([...state.players.flatMap((p) => (p.bot ? [p.id] : [])), ...extraBots])];
  useGameSounds(state);
  const [carMoving, setCarMoving] = useState(false);
  const { view, settling } = useSettledView(state, carMoving);
  // Edificios recién construidos: los tuyos los colocas tú (arrastrándolos); los de los
  // demás vuelan solos a su sitio. (En local, «tuyos» = de cualquier persona de esta pantalla.)
  const pieces = usePendingPieces(view, settling, (by) => (me !== null ? by === me : !view.players[by]?.bot));
  // Mientras tengas piezas por colocar a mano, la partida espera: no se tira, no se compra ni
  // se termina el turno (antes seguía y la pieza se quedaba flotando sobre el tablero).
  const placing = pieces.pending.some((p) => p.manual);
  useGhostRunner(replay, settling);
  // Pantalla de victoria: aparece al terminar (ya asentada la última jugada); se puede cerrar.
  const over = view.phase.t === 'over';
  const [hideVictory, setHideVictory] = useState(false);
  useEffect(() => { if (!over) setHideVictory(false); }, [over]);
  // (No a la vez que «¡ARRUINADO!» del último en caer: primero el sello y luego la victoria.)
  const [victoryReady, setVictoryReady] = useState(false);
  useEffect(() => {
    if (!over) { setVictoryReady(false); return; }
    let t: ReturnType<typeof setTimeout>;
    const check = () => { const busy = stampBusyMs(); if (busy > 0) t = setTimeout(check, busy + 300); else setVictoryReady(true); };
    t = setTimeout(check, 150); // (el sello se estampa en este mismo pintado: se le deja empezar)
    return () => clearTimeout(t);
  }, [over]);
  // Al terminar, la partida se apunta en el historial de este navegador.
  useEffect(() => { if (over) recordGame(view, me === null ? 'local' : 'online'); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  // Los errores se muestran unos segundos sobre el marco del turno.
  // (Cada error se enseña una vez: no vuelve con la jugada siguiente ni se va con la de la IA.)
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    setToast(error);
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [errorId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un doble clic no manda dos jugadas: el segundo clic caía en el botón que acababa de
  // aparecer (el del siguiente jugador, en local) y tiraba o pujaba por él.
  const lastAct = useRef(0);
  const canAct = connected && actor !== null && !bots.includes(actor) && (me === null || me === actor);
  // Online, cada jugada tiene un plazo (TURN_MS): poco antes de que se acabe, un aviso.
  const [hurry, setHurry] = useState(false);
  useEffect(() => {
    setHurry(false);
    if (me === null || !canAct || rawState.phase.t === 'over') return;
    const t = setTimeout(() => setHurry(true), TURN_MS - HURRY_MS);
    return () => clearTimeout(t);
  }, [rawState, canAct, me]); // (el estado del servidor: el plazo empieza con él, no con la animación)
  /** Puede jugar ahora mismo (le toca y no tiene piezas por colocar). */
  const canPlay = canAct && !placing;
  // Pagar a mano (PayTray): las compras abren antes la bandeja de billetes y salen con los
  // elegidos; las tiradas que pueden costar dinero (noches, permiso) piden al juego que espere
  // a que elijas (fase «pagar»).
  const handPay = usePayByHand();
  const [buying, setBuying] = useState<PayRequest | null>(null);
  const act = (a0: Action) => {
    if (placing) return; // (primero, colocar las piezas)
    const now = performance.now();
    if (now - lastAct.current < 450) return;
    lastAct.current = now;
    let a = a0;
    if (handPay && canAct && actor !== null) {
      if (a.type === 'rollNights' || a.type === 'requestBuild') a = { ...a, holdPay: true };
      const cost = payCost(state, actor, a);
      if (cost) {
        const send = a;
        setBuying({
          key: `buy-${now}`, amount: cost.amount, to: cost.to, wallet: state.players[actor].notes, kind: cost.kind,
          players: state.players, color: state.players[actor].color,
          pay: (notes) => { setBuying(null); rawAct({ ...send, notes } as Action); },
          cancel: () => setBuying(null),
        });
        return;
      }
    }
    rawAct(a);
  };
  // La compra pendiente caduca si cambia la jugada (otro turno, una subasta…).
  useEffect(() => setBuying(null), [state.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  // Fase «pagar»: el importe ya se sabe (estancia, permiso); a mano, la bandeja; si no, ya.
  const owed = state.phase.t === 'pay' && canAct ? state.phase.debt : null;
  useEffect(() => { if (owed && !handPay) rawAct({ type: 'pay' }); }, [owed, handPay]); // eslint-disable-line react-hooks/exhaustive-deps
  // (Sale cuando el dado ya ha caído y se ha visto el resultado: si no, la tapaba.)
  const [owedShown, setOwedShown] = useState(false);
  useEffect(() => {
    setOwedShown(false);
    if (!owed || !handPay) return;
    const t = setTimeout(() => setOwedShown(true), diceMs() + 800);
    return () => clearTimeout(t);
  }, [owed, handPay]);
  // Dar el cambio (fase «change»): te toca devolver al que te pagó de más. A mano, la
  // bandeja (con el cambio justo ya elegido); si no, se da solo.
  const giving = state.phase.t === 'change' && canAct ? state.phase : null;
  useEffect(() => { if (giving && !handPay) rawAct({ type: 'giveChange' }); }, [giving, handPay]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeReq: PayRequest | null = giving && handPay && actor !== null && !settling ? {
    key: `change-${state.fxSeq}`, amount: giving.amount, wallet: state.players[actor].notes, change: true, kind: 'change',
    players: state.players, color: state.players[actor].color,
    to: state.players[giving.to].name, pay: (notes) => rawAct({ type: 'giveChange', notes }),
  } : null;
  const ghostPay = useGhostPay();
  const payReq: PayRequest | null = buying ?? (owed && handPay && owedShown && actor !== null && !settling ? {
    key: `owe-${state.fxSeq}`, amount: owed.amount, wallet: state.players[actor].notes, kind: debtKind(owed),
    players: state.players, color: state.players[actor].color,
    to: owed.creditor === null ? null : state.players[owed.creditor].name,
    pay: (notes) => rawAct({ type: 'pay', notes }),
  } : null);
  // Juega un rival: se ve su panel tal cual (solo de mirar) y su puntero lo pulsa.
  const spectate = !canAct && actor !== null && state.phase.t !== 'over' && (me === null ? bots.includes(actor) : actor !== me);
  const shownPick = canAct || spectate ? pick : null;
  // Antes de tirar, quien tiene el turno ve qué le espera a 1..6 casillas.
  const danger = canAct && !settling && view.phase.t === 'roll' ? risksAhead(view, view.current) : null;
  // Las tiradas del dado numérico se hacen pulsando el propio dado.
  const rollPhase = state.phase.t;
  const diceRoll = canPlay && !settling && (rollPhase === 'order' || rollPhase === 'roll' || rollPhase === 'stay')
    ? () => act(rollPhase === 'stay' ? { type: 'rollNights' } : { type: 'roll' }) : undefined;
  // El permiso de obra se pide pulsando el dado de permisos, con lo elegido en el panel.
  const [buildPick, setBuildPick] = useState<BuildPick | null>(null);
  const atBuild = state.phase.t === 'action' && !state.phase.done && SPACES[state.players[state.current].pos].kind === 'build';
  const buildRoll = canPlay && !settling && atBuild && buildPick
    ? () => act({ type: 'requestBuild', hotel: buildPick.hotel, count: buildPick.count }) : undefined;
  // En modo pausado la obra también se pide en el tablero: tocando los solares de tus hoteles.
  const planHotels = buildRoll && handPay && !payReq
    ? ownedHotels(state, state.current).filter((h) => state.hotels[h].boughtTurn !== state.turn && !isComplete(state, h)) : [];
  // (Concedido, mientras lo pagas: los planos pedidos siguen en sus solares.)
  const paying = handPay && state.phase.t === 'pay' ? state.phase.debt.build ?? null : null;
  const rollLabel = rollPhase === 'stay' ? tr('Tirar noches', 'Roll nights') : rollPhase === 'order' ? tr('Tirar para empezar', 'Roll to start') : tr('Tirar el dado', 'Roll the die');

  // La tarjeta del hotel en pequeño cuando ayuda a decidir (estancia, obra, compras, subasta);
  // con lo ya asentado en el tablero, para que no se adelante a la animación.
  const { peek, key: peekKey } = usePeek({ state: view, canAct, buildPick, pick });

  // La selección de entrada caduca si cambia la fase.
  // (Por número de jugada: el registro se corta en 200 líneas y su largo deja de cambiar.)
  const phaseKey = state.fxSeq ?? 0;
  useEffect(() => setPick(null), [phaseKey]);

  // «¡ES TU TURNO!» cuando te toca tirar. La ronda solo avanza al cambiar quien tira:
  // al repetir por sacar un 6 no vuelve a saltar (aunque sí se repite si no tiras).
  const rollActor = !settling && (view.phase.t === 'roll' || view.phase.t === 'order') ? actor : null;
  const lastRollActor = useRef<number | null>(null);
  const rollRound = useRef(0);
  if (rollActor !== null && rollActor !== lastRollActor.current) { lastRollActor.current = rollActor; rollRound.current++; }
  const localHumans = state.players.filter((p) => !p.bot).length;
  // «Tú» para «¡ARRUINADO!»: online, tu asiento; en local, la persona si solo hay una (con
  // varias, sale con el nombre). Los rótulos de evento, en local, son de cualquier persona.
  const isYou = (id: number) => (me !== null ? id === me : localHumans <= 1 && !view.players[id]?.bot);
  const stampWho = actor !== null ? state.players[actor] : null;
  const stampText: StampLine[] = me !== null || localHumans <= 1 ? [{ t: tr('¡ES TU TURNO!', 'YOUR TURN!') }]
    : [{ t: tr('¡TURNO DE', 'YOUR TURN,'), small: true }, { t: `${stampWho?.name.toUpperCase()}!` }];
  // Devolver el cambio a mano: no es tu turno y es fácil no enterarse, así que también se estampa
  // (y se repite mientras no lo des). En el modo dinámico el cambio se da solo.
  const changeWho = giving ? state.players[giving.by] : null;
  const changeText: StampLine[] = me !== null || localHumans <= 1 ? [{ t: tr('¡DEVUELVE EL CAMBIO!', 'GIVE THE CHANGE!') }]
    : [{ t: tr('¡DEVUELVE EL CAMBIO,', 'GIVE THE CHANGE,'), small: true }, { t: `${changeWho?.name.toUpperCase()}!` }];

  // El panel del turno se tiñe del color de quien juega (mientras rueda el dado, del que ha tirado).
  const turnColor = state.players[settling && state.lastRoll ? state.lastRoll.by : actor ?? state.current]?.color;

  // Tu puntero, de tu color y con tu nombre. En local, el de quien juega en esta pantalla
  // (si solo hay una persona, siempre el suyo; si hay varias, el de la que tiene el turno).
  const humans = state.players.filter((p) => !p.bot);
  const mine = me !== null ? state.players[me]
    : humans.length === 1 ? humans[0]
    : actor !== null && !bots.includes(actor) ? state.players[actor] : null;
  const myCursor = useMemo(() => (mine ? cursorCss(mine.color) : null), [mine?.color]); // eslint-disable-line react-hooks/exhaustive-deps

  // El último mensaje del chat que no es tuyo: si el chat está plegado, sale en una burbuja.
  const lastMsg = chat ? [...chat.messages].reverse().find((m) => m.from !== me) : undefined;
  const lastChat: ChatNote | null = lastMsg ? {
    key: `${lastMsg.at}-${chat!.messages.length}`,
    who: lastMsg.from === -1 ? '🔔' : lastMsg.name ? botName(lastMsg.name) : state.players[lastMsg.from]?.name ?? '¿?',
    color: lastMsg.from >= 0 ? ink(state.players[lastMsg.from]?.color) ?? undefined : undefined,
    text: L(lastMsg.text),
  } : null;


  // La barra (reloj, reglas, sonido…): en el móvil en vertical, arriba del todo, encima del tablero.
  const headOnTop = useMedia(PHONE_PORTRAIT);
  const sideHead = (
    <div className="side-head">
      {header}
      <GameClock startedAt={state.startedAt} endedAt={view.phase.t === 'over' ? state.endedAt : undefined} />
      <RulesHelp />
      <SoundToggle />
    </div>
  );

  return (
    <div className={`game${myCursor ? ' own-cursor' : ''}`} style={myCursor ? { '--my-cursor': myCursor.arrow, '--my-hand': myCursor.hand } as React.CSSProperties : undefined}>
      {/* El mismo fondo que la portada: el tablero bajo un velo morado oscuro. */}
      <div className="landing-bg" aria-hidden />
      {headOnTop && <div className="top-head">{sideHead}</div>}
      <main className="board-col" ref={boardCol}>
        <BoardView
          state={view}
          pending={pieces.pending}
          plan={planHotels.length ? { hotels: planHotels, pick: buildPick, onPick: pickBuildOnBoard }
            : paying ? { hotels: [paying.hotel], pick: paying, onPick: () => {}, fixed: true } : null}
          onMovingChange={setCarMoving}
          danger={danger}
          highlight={shownPick ? shownPick.spaces : []}
          pickHotel={shownPick ? shownPick.hotel : undefined}
          onSpaceClick={(space) => canAct && pick && act({ type: 'placeEntrance', hotel: pick.hotel, space })}
          onHotelClick={setHotel}
        >
          <PermitDie roll={state.lastRoll} seq={state.rollSeq} onRoll={buildRoll} label={tr('Pedir el permiso de obra', 'Ask for the building permit')} />
        </BoardView>
        {zoom.zoomed && <button className="zoom-reset" onClick={zoom.reset} title={tr('Ver todo el tablero', 'See the whole board')}><Icon name="expand" size={16} /> {tr('Ver todo', 'Full board')}</button>}
        <AuctionStage state={state} canAct={canAct} spectate={spectate} act={act} />
        <Tip state={view} active={canAct && !settling} />
      </main>
      <aside className="side">
        {!headOnTop && sideHead}
        <div className="turn-box tinted" style={{ '--turn-c': turnColor } as React.CSSProperties}>
          <DiceView roll={state.lastRoll} seq={state.rollSeq} players={state.players} turn={state.current}
            space={SPACES[state.players[state.current].pos]} settling={settling} onRoll={diceRoll} rollLabel={rollLabel} />
          <ActionPanel state={state} actor={actor} canAct={canPlay} placing={canAct && placing} spectate={spectate} settling={settling} act={act} pick={pick} setPick={setPick} onBuildPick={setBuildPick} onBuildRoll={buildRoll} onDiceRoll={diceRoll}
            onShowResults={() => setHideVictory(false)} />
        </div>
        <div className="players" data-count={state.players.length}>
          {state.players.map((p) => (
            <PlayerCard key={p.id} state={view} player={p.id} cash={state.players[p.id]?.cash} notes={state.players[p.id]?.notes} me={me} onHotel={setHotel} voice={voice} bot={bots.includes(p.id)} away={away.includes(p.id)} />
          ))}
        </div>
        <LogDock log={view.log} chat={!!chat} chatCount={chat?.messages.length ?? 0} lastChat={lastChat}>
          {chat ? (
            // Online: el registro se queda con la mitad y el chat con la otra.
            <div className="log-chat">
              <LogPanel log={view.log} />
              <ChatPanel chat={chat} players={state.players} me={me} />
            </div>
          ) : (
            <LogPanel log={view.log} />
          )}
        </LogDock>
      </aside>
      {/* La tarjeta del hotel cuando ayuda a decidir: abajo a la derecha, sin tapar el tablero. */}
      <CardPeek peek={peek} peekKey={peekKey} onOpen={setHotel} />
      {hotel && <HotelModal hotel={hotel} state={view} onClose={() => setHotel(null)} />}
      <div className="toast-layer" role="status" aria-live="polite">
        {toast && <div className="error" onClick={() => setToast(null)}>{L(toast)}</div>}
        {!toast && hurry && <div className="error hurry">⏱️ {tr('¡Te quedan {n} segundos! Si no juegas, la IA jugará por ti.', "{n} seconds left! If you don't play, the AI will play for you.", { n: HURRY_MS / 1000 })}</div>}
        {me !== null && idle.includes(me) && onBack && (
          <div className="error idle-back">
            ⏱️ {tr('La IA está jugando por ti porque no movías.', "The AI is playing for you because you weren't moving.")}
            <button className="big" onClick={onBack}>▶ {tr('Vuelvo a jugar', "I'm back")}</button>
          </div>
        )}
      </div>
      <MoneyFlights state={state} mine={(id) => (me !== null ? id === me : !view.players[id]?.bot)} />
      <HotelFlights state={view} />
      <GhostLayer />
      <PayTray req={payReq ?? changeReq ?? ghostPay} />
      <PlacementLayer piece={pieces.active} onDone={pieces.done} />
      {/* Poner una entrada arrastrando la pieza hasta un hueco (en modo pausado; si no, tocándolo). */}
      {canAct && pick && !settling && !payReq && handPay && (
        <EntranceDrag key={`${pick.hotel}:${pick.spaces.join(',')}`} hotel={pick.hotel} spaces={pick.spaces}
          onPlace={(space) => act({ type: 'placeEntrance', hotel: pick.hotel, space })} />
      )}
      <RuinStamp players={view.players} isYou={isYou} />
      {/* (Online: en local, quien abandona está delante de la pantalla.) */}
      {me !== null && <SeatStamp players={view.players} away={away} idle={idle} isYou={isYou} />}
      <EventStamp view={view} settling={settling} isYou={(id) => (me !== null ? id === me : !view.players[id]?.bot)} />
      {stampWho && <TurnStamp active={canAct && rollActor !== null} turnKey={`${view.phase.t}:${rollRound.current}`} text={stampText} color={stampWho.color} />}
      {changeWho && <TurnStamp active={!!changeReq} turnKey={`change:${state.fxSeq}`} text={changeText} color={changeWho.color} />}
      {mine && <OwnCursor key={mine.id} color={mine.color} name={mine.name} waiting={!canAct || view.phase.t === 'over'} out={!!view.players[mine.id]?.out} />}
      {chat?.reactions && <ReactionLayer reactions={chat.reactions.filter((r) => !chat.muted?.includes(state.players[r.from]?.name))} />}
      {over && victoryReady && !hideVictory && <Victory state={view} onClose={() => setHideVictory(true)} actions={endActions} />}
    </div>
  );
}

