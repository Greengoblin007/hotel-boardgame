import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { DENOMS, choosePayment, emptyNotes, exact, total, type Denom, type Notes } from '../game/wallet';
import { landPrice, type Action, type GameState } from '../game/engine';
import { HOTELS } from '../game/hotels';
import { fmt, ink, moneyImage } from './assets';
import { Named } from './Named';
import { tr } from './i18n';
import { byHand, setPlayMode, useByHand } from './playMode';
import { sfx } from './sound';

// Pagar a mano: al tocarte pagar salen tus billetes en grande y los vas entregando tú, uno a
// uno, como en la mesa (si te pasas, te devuelven el cambio); «Propuesta del juego» los pone
// de golpe. Si te quedas un rato sin tocar nada, se paga sola (con lo elegido, si llega).

/** Si pasa este tiempo sin que toques un billete, se paga sola. */
const AUTO_MS = 15_000;
/** El cambio, si no lo das, se da solo antes (el que pagó está esperando). */
const CHANGE_AUTO_MS = 10_000;

// --- A mano o solo: lo decide el modo de juego (playMode.ts: pausado o dinámico) -------
export const payByHand = byHand;
export const setPayByHand = (on: boolean) => setPlayMode(on ? 'paused' : 'dynamic');
export const usePayByHand = useByHand;

/** Un pago pendiente: cuánto, a quién (texto) y qué hacer con los billetes elegidos. */
export interface PayRequest {
  key: string;
  amount: number;
  /** A quién: su nombre, o null si es la banca. */
  to: string | null;
  wallet: Notes;
  pay: (notes: Notes) => void;
  /** Si se puede echar atrás (una compra); el pago de una estancia, no. */
  cancel?: () => void;
  /** De otro jugador, repetido por su puntero fantasma: empieza vacía y no se toca. */
  spectate?: boolean;
  /** (De otro jugador) quién paga o devuelve: el título habla de él, no de «tú». */
  by?: string;
  /** Devolver un cambio: tiene que ser justo (ni más ni menos) y se pulsa DEVOLVER. */
  change?: boolean;
  /** Qué se paga: el encabezado grande (si no, PAGAR o DEVOLVER EL CAMBIO). */
  kind?: PayKind;
  /** Los jugadores (sus nombres van en el color de su ficha) y el color de quien paga. */
  players?: { name: string; color: string }[];
  color?: string;
}

/** Lo que cuesta una jugada y a quién (null = la banca), en el estado de antes; null si nada. */
/** Qué se paga (para el encabezado grande de la bandeja). */
export type PayKind = 'land' | 'forced' | 'entrance' | 'facilities' | 'build' | 'stay' | 'change' | 'pay';

/** Qué se paga en la fase «pagar» (estancia, obra u otra deuda). */
export const debtKind = (d: { stay?: unknown; build?: unknown }): PayKind => (d.stay ? 'stay' : d.build ? 'build' : 'pay');

export function payCost(G: GameState, actor: number, a: Action): { amount: number; to: string | null; kind: PayKind } | null {
  if (a.type === 'buyLand') {
    const price = landPrice(G, actor, a.hotel);
    const owner = G.hotels[a.hotel].owner;
    return price ? { amount: price, to: owner === null ? null : G.players[owner].name, kind: owner === null ? 'land' : 'forced' } : null;
  }
  if (a.type === 'placeEntrance' && G.phase.t === 'townHall') return { amount: HOTELS[a.hotel].entrance, to: null, kind: 'entrance' };
  if (a.type === 'buyFacilities') return { amount: HOTELS[a.hotel].facilities, to: null, kind: 'facilities' };
  if (a.type === 'giveChange' && G.phase.t === 'change') return { amount: G.phase.amount, to: G.players[G.phase.to].name, kind: 'change' };
  if (a.type === 'pay' && G.phase.t === 'pay') {
    const c = G.phase.debt.creditor;
    return { amount: G.phase.debt.amount, to: c === null ? null : G.players[c].name, kind: debtKind(G.phase.debt) };
  }
  return null;
}

/** El encabezado grande de la bandeja y su color: verde lo que compras o construyes, rojo la
 *  estancia (una pérdida), ámbar devolver el cambio (no es tu turno: que destaque). */
const PAY_TITLES: Record<PayKind, { text: () => string; tone: 'buy' | 'loss' | 'change' | 'plain' }> = {
  land: { text: () => tr('COMPRAR TERRENO', 'BUY LAND'), tone: 'buy' },
  forced: { text: () => tr('COMPRA FORZOSA', 'FORCED PURCHASE'), tone: 'buy' },
  entrance: { text: () => tr('COMPRAR ENTRADA', 'BUY ENTRANCE'), tone: 'buy' },
  facilities: { text: () => tr('COMPRAR ZONA RECREATIVA', 'BUY LEISURE AREA'), tone: 'buy' },
  build: { text: () => tr('PAGAR LA OBRA', 'PAY FOR THE BUILDING'), tone: 'buy' },
  stay: { text: () => tr('PAGAR ESTANCIA', 'PAY FOR THE STAY'), tone: 'loss' },
  change: { text: () => tr('DEVOLVER EL CAMBIO', 'GIVE THE CHANGE'), tone: 'change' },
  pay: { text: () => tr('PAGAR', 'PAY'), tone: 'plain' },
};

// --- La bandeja de un rival, mientras su puntero fantasma repite el pago ---------------
let ghostReq: PayRequest | null = null;
const ghostSubs = new Set<() => void>();
export function setGhostPay(req: PayRequest | null) { ghostReq = req; ghostSubs.forEach((f) => f()); }
export const useGhostPay = () => useSyncExternalStore((f) => { ghostSubs.add(f); return () => ghostSubs.delete(f); }, () => ghostReq);

export function PayTray({ req }: { req: PayRequest | null }) {
  if (!req) return null;
  // Dentro de la partida, con su altura: por encima del dado que vuela al tablero y por
  // debajo de los punteros (el de un rival tiene que verse entregando sus billetes).
  return createPortal(<Tray key={req.key} req={req} />, document.querySelector('.game') ?? document.body);
}

function Tray({ req }: { req: PayRequest }) {
  // (El cambio, justo: el que dé el juego con tus billetes; un pago, lo que menos se pase.)
  const suggested = () => (req.change ? exact(req.wallet, req.amount) ?? emptyNotes() : choosePayment(req.wallet, req.amount));
  // Empieza vacía: los billetes los eliges tú (los de un rival, su puntero).
  const [hand, setHand] = useState<Notes>(emptyNotes);
  const handed = total(hand);
  const short = req.amount - handed;
  const change = handed - req.amount;
  // Un cambio tiene que ser justo; un pago, llegar al importe.
  const ok = req.change ? handed === req.amount : short <= 0;
  const sent = useRef(false);
  const send = (notes: Notes) => {
    if (sent.current) return;
    sent.current = true;
    sfx.notes(Math.min(6, Math.max(2, DENOMS.reduce((a, d) => a + notes[d], 0))));
    req.pay(notes);
  };
  // Si te quedas un rato sin tocar nada, se paga sola (con lo elegido si llega; si no, con lo
  // que propone el juego). Cada billete que tocas vuelve a dar ese tiempo.
  const latest = useRef(hand);
  latest.current = hand;
  // (El relojito también vuelve a empezar con cada billete.)
  const touches = useRef({ hand, n: 0 });
  if (touches.current.hand !== hand) touches.current = { hand, n: touches.current.n + 1 };
  useEffect(() => {
    if (req.spectate) return;
    const good = (n: Notes) => (req.change ? total(n) === req.amount : total(n) >= req.amount);
    const t = setTimeout(() => send(good(latest.current) ? latest.current : suggested()), req.change ? CHANGE_AUTO_MS : AUTO_MS);
    return () => clearTimeout(t);
  }, [hand]); // eslint-disable-line react-hooks/exhaustive-deps

  const give = (d: Denom) => { if (hand[d] < req.wallet[d]) { sfx.note(); setHand({ ...hand, [d]: hand[d] + 1 }); } };
  const takeBack = (d: Denom) => { if (hand[d] > 0) { sfx.note(true); setHand({ ...hand, [d]: hand[d] - 1 }); } };
  const left = (d: Denom) => req.wallet[d] - hand[d];

  return (
    <div className={`pay-tray${req.spectate ? ' spectating' : ''}`} role="dialog" aria-modal="false" aria-label={tr('Pagar', 'Pay')}>
      {/* El color de quien paga: los «×N» de sus billetes y la etiqueta de lo que tiene. */}
      <div className="pay-box" style={req.color ? { '--payer': req.color, '--payer-ink': ink(req.color) } as React.CSSProperties : undefined}>
        {(() => {
          const t = PAY_TITLES[req.kind ?? (req.change ? 'change' : 'pay')];
          return <div className={`pay-title ${t.tone}`}>{t.text()}</div>;
        })()}
        <div className="pay-head">
          <span className="pay-what"><Named players={req.players ?? []} text={req.by !== undefined
            ? req.change
              ? tr('{who} devuelve {price} de cambio a {to}', '{who} gives {price} change back to {to}', { who: req.by, price: fmt(req.amount), to: req.to ?? '' })
              : req.to === null
                ? tr('{who} paga {price} a la banca', '{who} pays {price} to the bank', { who: req.by, price: fmt(req.amount) })
                : tr('{who} paga {price} a {to}', '{who} pays {price} to {to}', { who: req.by, price: fmt(req.amount), to: req.to })
            : req.change
              ? tr('Devuelves {price} de cambio a {who}', 'You give {price} change to {who}', { price: fmt(req.amount), who: req.to ?? '' })
              : req.to === null
                ? tr('Pagas {price} a la banca', 'You pay {price} to the bank', { price: fmt(req.amount) })
                : tr('Pagas {price} a {who}', 'You pay {price} to {who}', { price: fmt(req.amount), who: req.to })} /></span>
          {/* Lo que tienes en total (antes de entregar nada), para decidir sabiendo lo que hay. */}
          <span className="pay-cash" title={tr('Todo tu dinero en billetes', 'All your money in banknotes')}>
            {req.by !== undefined
              ? tr('{who} tiene {price}', '{who} has {price}', { who: req.by, price: fmt(total(req.wallet)) })
              : tr('Tienes {price}', 'You have {price}', { price: fmt(total(req.wallet)) })}
          </span>
          {!req.spectate && <span key={touches.current.n} className="pay-timer" style={{ animationDuration: `${req.change ? CHANGE_AUTO_MS : AUTO_MS}ms` }} aria-hidden />}
        </div>
        {/* Tu cartera: toca un billete para entregarlo. */}
        <div className="pay-wallet">
          {DENOMS.map((d) => (
            <button key={d} className={`pay-pile${left(d) ? '' : ' empty'}`} disabled={!left(d)} onClick={() => give(d)} data-ghost={`give-${d}`}
              title={tr('Entregar un billete de {price}', 'Hand over a {price} note', { price: fmt(d) })}>
              <NoteStack d={d} n={left(d)} />
              <span className="count">×{left(d)}</span>
              {/* El valor en grande: en el dibujo del billete se lee mal. */}
              <span className="value">{fmt(d)}</span>
            </button>
          ))}
        </div>
        {/* Lo que entregas: toca un billete para quedártelo. */}
        <div className="pay-hand" aria-label={tr('Lo que entregas', 'What you hand over')}>
          {/* Un montón por valor, que crece con cada billete que das y baja al quedártelo. */}
          {DENOMS.filter((d) => hand[d] > 0).map((d) => (
            <button key={d} className="pay-note" onClick={() => takeBack(d)} title={tr('Quedarte un billete de {price}', 'Keep one {price} note', { price: fmt(d) })}>
              <NoteStack d={d} n={hand[d]} />
              {hand[d] > 1 && <span className="count">×{hand[d]}</span>}
              <span className="value">{fmt(d)}</span>
            </button>
          ))}
          {handed === 0 && <span className="pay-empty">{tr('Toca tus billetes para entregarlos', 'Tap your notes to hand them over')}</span>}
        </div>
        <div className={`pay-sum${!ok ? ' short' : ''}`}>
          {/* (La de otro jugador, sin «tú»: lo que lleva entregado y lo que falta o sobra.) */}
          {req.by !== undefined
            ? short > 0
              ? tr('{given} · faltan {left}', '{given} · {left} short', { given: fmt(handed), left: fmt(short) })
              : change > 0
                ? tr('{given} · cambio {change}', '{given} · change {change}', { given: fmt(handed), change: fmt(change) })
                : tr('{given} · justo', '{given} · exact', { given: fmt(handed) })
            : req.change
            ? short > 0
              ? tr('Devuelves {given} · faltan {left}', 'You give {given} · {left} short', { given: fmt(handed), left: fmt(short) })
              : change > 0
                ? tr('Devuelves {given} · te pasas {over}', 'You give {given} · {over} too much', { given: fmt(handed), over: fmt(change) })
                : tr('Devuelves {given} · justo', 'You give {given} · exact', { given: fmt(handed) })
            : short > 0
            ? tr('Entregas {given} · faltan {left}', 'You hand {given} · {left} short', { given: fmt(handed), left: fmt(short) })
            : change > 0
              ? tr('Entregas {given} · te devuelven {change}', 'You hand {given} · you get {change} back', { given: fmt(handed), change: fmt(change) })
              : tr('Entregas {given} · justo', 'You hand {given} · exact', { given: fmt(handed) })}
        </div>
        <div className="pay-actions">
          {req.cancel && <button className="pay-minor" onClick={() => { sent.current = true; req.cancel!(); }}>{tr('Volver', 'Back')}</button>}
          {!req.spectate && (
            <button className="pay-minor" onClick={() => { sfx.notes(3); setHand(suggested()); }} disabled={DENOMS.every((d) => hand[d] === suggested()[d])}>
              {tr('Propuesta del juego', 'Game suggestion')}
            </button>
          )}
          <button className="big must pay-go" data-ghost="pay" disabled={!ok} onClick={() => send(hand)}>{req.change ? tr('DEVOLVER', 'GIVE BACK') : tr('PAGAR', 'PAY')}</button>
        </div>
      </div>
    </div>
  );
}

/** Cuántos billetes se dibujan como mucho en un montón (más, no se distinguen). */
const STACK_MAX = 6;

/**
 * Un montón de billetes del mismo valor, uno encima de otro y algo desordenados, como en la
 * mesa: crece o baja al dar y quitar billetes (el de arriba entra con un pequeño golpe).
 * Vacío, se ve la silueta del billete.
 */
function NoteStack({ d, n }: { d: Denom; n: number }) {
  const shown = Math.max(1, Math.min(n, STACK_MAX));
  return (
    <span className={`note-stack${n ? '' : ' empty'}`}>
      {Array.from({ length: shown }, (_, i) => (
        <img key={i} src={moneyImage(d)} alt={i === 0 ? fmt(d) : ''} draggable={false}
          className={i === shown - 1 && n > 0 ? 'top' : undefined}
          style={{ transform: `translate(${i * 3}%, ${-i * 7}%) rotate(${(i % 2 ? 1 : -1) * Math.min(i, 3) * 1.6}deg)` }} />
      ))}
    </span>
  );
}
