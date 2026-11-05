import { useEffect, useRef, useState } from 'react';
import { BID_STEP, type Action, type GameState } from '../game/engine';
import { QUICK_BIDS } from '../game/ghostPlan';
import { HOTELS } from '../game/hotels';
import { fmt, logoImage, ink, isLight } from './assets';
import { tr } from './i18n';

/** Segundos que tiene cada postor para decidirse; si se acaban, pasa. */
export const AUCTION_SECONDS = 20;

/**
 * Subasta en el centro del tablero, a la vista de todos: el hotel, la puja más alta en
 * grande, los postores con su turno, un temporizador y pujas rápidas para quien le toca.
 */
export function AuctionStage({ state, canAct, spectate = false, act: realAct }: {
  state: GameState; canAct: boolean;
  /** Puja un rival: se ven sus botones (solo de mirar) y los pulsa su puntero fantasma. */
  spectate?: boolean; act: (a: Action) => void;
}) {
  const act = canAct ? realAct : () => {};
  const p = state.phase;
  const auction = p.t === 'auction' ? p : null;
  // El reloj vuelve a empezar con cada jugada (puja, pase, subasta nueva): fxSeq nunca se repite.
  const key = auction ? `${state.fxSeq ?? 0}:${auction.active[auction.turn]}` : '';
  const leftMs = useCountdown(key, AUCTION_SECONDS);
  const left = Math.ceil(leftMs / 1000);
  const passed = useRef('');
  useEffect(() => {
    if (!auction || !canAct || left > 0 || passed.current === key) return;
    passed.current = key;
    act({ type: 'pass' });
  }, [left, key, canAct]); // eslint-disable-line react-hooks/exhaustive-deps

  const min = auction ? auction.bid + BID_STEP : BID_STEP;
  const [amount, setAmount] = useState(min);
  useEffect(() => setAmount(min), [min]);
  if (!auction) return null;

  const def = HOTELS[auction.hotel];
  const bidderId = auction.active[auction.turn];
  const bidder = state.players[bidderId];
  const leader = auction.bidder === null ? null : state.players[auction.bidder];
  const seller = state.players[auction.seller];
  const quick = QUICK_BIDS.map((k) => auction.bid + k).filter((v) => v <= bidder.cash);
  const urgent = left <= 5;

  return (
    <div className="auction-stage" style={{ '--pc': bidder.color, '--c': def.color } as React.CSSProperties}>
      <div className="auction-card">
        <div className="auction-head">
          <span className="auction-gavel">🔨</span>
          <span>{tr('Subasta', 'Auction')}</span>
        </div>
        <img className="auction-logo" src={logoImage(auction.hotel)} alt={def.name} />
        <p className="auction-seller">{tr('vende', 'sold by')} <b style={{ color: ink(seller.color) }}>{seller.name}</b> · {state.hotels[auction.hotel].built} {tr('edificios', 'buildings')}{state.hotels[auction.hotel].facilities ? tr(' + zona', ' + leisure area') : ''}</p>

        <div key={auction.bid} className="auction-bid">
          {leader ? <>{fmt(auction.bid)}<small style={{ color: ink(leader.color) }}>{leader.name}</small></> : <span className="none">{tr('Sin pujas', 'No bids')}</span>}
        </div>

        <div className="auction-bidders">
          {[...auction.active, ...(auction.bidder !== null && !auction.active.includes(auction.bidder) ? [auction.bidder] : [])].map((id) => {
            const pl = state.players[id];
            return (
              <span key={id} title={pl.name} className={`bidder${id === bidderId ? ' now' : ''}${id === auction.bidder ? ' lead' : ''}${isLight(pl.color) ? ' light-pc' : ''}`} style={{ '--pc': pl.color, '--pc-ink': ink(pl.color) } as React.CSSProperties}>
                {id === auction.bidder && '👑 '}{pl.name}
              </span>
            );
          })}
        </div>

        <div className={`auction-timer${urgent ? ' urgent' : ''}`}>
          <div className="bar" style={{ transform: `scaleX(${leftMs / (AUCTION_SECONDS * 1000)})` }} />
          <span>{tr('Le toca a', 'Turn of')} <b>{bidder.name}</b> · {left} s</span>
        </div>

        {canAct || spectate ? (
          <div className={`auction-controls${spectate ? ' spectating' : ''}`} {...(spectate ? { inert: '' } : {})}>
            <p className="info">{spectate ? tr('{who} tiene', '{who} has', { who: bidder.name }) : tr('Tienes', 'You have')} {fmt(bidder.cash)}</p>
            {bidder.cash < min && <p className="info warn">{tr('No te llega para superar la puja (mínimo {price}): solo puedes pasar.', 'You can\'t outbid (minimum {price}): you can only pass.', { price: fmt(min) })}</p>}
            <div className="auction-quick">
              {quick.map((v) => (
                <button key={v} className="big" data-ghost={`bid-${v}`} onClick={() => act({ type: 'bid', amount: v })}>
                  <small>+{fmt(v - auction.bid)}</small>{fmt(v)}
                </button>
              ))}
            </div>
            <div className="auction-row">
               <input type="number" data-ghost="bid-input" step={BID_STEP} min={min} max={bidder.cash} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
              <button className="big" data-ghost="bid" disabled={amount < min || amount > bidder.cash || amount % BID_STEP !== 0} onClick={() => act({ type: 'bid', amount })}>{tr('Pujar', 'Bid')} {fmt(amount)}</button>
              <button className="big secondary" data-ghost="pass" onClick={() => act({ type: 'pass' })}>{tr('Pasar', 'Pass')}</button>
            </div>
          </div>
        ) : (
          <p className="auction-wait">{tr('Esperando la puja de', 'Waiting for the bid of')} <b style={{ color: ink(bidder.color) }}>{bidder.name}</b>…</p>
        )}
      </div>
    </div>
  );
}

/** Lo que como mucho se para el reloj de un postor (para que nadie bloquee la subasta). */
const MAX_PAUSE_MS = 60_000;

/**
 * Segundos que quedan desde que cambió `key`. La cuenta se reinicia en el mismo render en
 * que cambia la clave (no en un efecto posterior): si no, el siguiente postor heredaba el
 * «0» del anterior y pasaba al instante sin poder pujar.
 * Mientras haya un consejo o una ventana abiertos (reglas, abandonar…) el reloj se para:
 * si no, se pasaba sin querer por estar leyendo.
 */
/** (Devuelve los milisegundos que quedan.) */
function useCountdown(key: string, seconds: number): number {
  const [clock, setClock] = useState({ key, end: Date.now() + seconds * 1000, paused: 0 });
  const [, tick] = useState(0);
  let current = clock;
  if (clock.key !== key) {
    current = { key, end: Date.now() + seconds * 1000, paused: 0 };
    setClock(current);
  }
  useEffect(() => {
    if (!key) return;
    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      if (document.querySelector('.tip, [role="dialog"]')) {
        setClock((c) => (c.key !== key || c.paused >= MAX_PAUSE_MS ? c : { ...c, end: c.end + dt, paused: c.paused + dt }));
      }
      tick((n) => n + 1);
    }, 250);
    return () => clearInterval(t);
  }, [key]);
  if (!key) return seconds * 1000;
  return Math.max(0, current.end - Date.now());
}
