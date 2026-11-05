import { isComplete, nightlyRate, ownedHotels, stars, type GameState } from '../game/engine';
import { HOTELS, type HotelId } from '../game/hotels';
import { DENOMS, type Notes } from '../game/wallet';
import type { VoiceUi } from '../net/useVoice';
import { MicBadge, VoiceWave } from './VoiceControls';
import { cardImage, fmt, ink, logoImage, moneyImage } from './assets';
import { Named } from './Named';
import { L, tr } from './i18n';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { useHeldCash, useHeldNotes } from './MoneyFlights';

/** `cash`, `notes`: su dinero y sus billetes en la última jugada (sin esperar a que se asiente): se
 *  muestran con lo que aún vuela (MoneyFlights), así cambian justo cuando salen o llegan sus billetes. */
export function PlayerCard({ state, player, me, onHotel, voice, bot, away, cash, notes }: { state: GameState; player: number; me: number | null; onHotel: (h: HotelId) => void; voice?: VoiceUi | null; bot?: boolean; away?: boolean; cash?: number; notes?: Notes }) {
  const p = state.players[player];
  const shownCash = (cash ?? p.cash) + useHeldCash(player);
  const shownNotes = useHeldNotes(player) ?? notes ?? p.notes;
  const hotels = ownedHotels(state, p.id);
  return (
    <div className={`player-card${p.id === state.current ? ' turn' : ''}${p.out ? ' out' : ''}`} data-player={p.id} style={{ '--pc': p.color, '--pc-ink': ink(p.color) } as React.CSSProperties}>
      <div className="player-head">
        <span className="token" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</span>
        <div className="player-name">
          {/* El nombre en el color de su ficha (en tono legible: el amarillo, más oscuro). */}
          <b style={{ color: ink(p.color) }}>{p.name}</b>
          {p.id === me && <small className="you">{tr('tú', 'you')}</small>}
          {bot && (away
            ? <small className="bot-tag away" title={tr('Se ha desconectado: la IA juega en su lugar hasta que vuelva', "Disconnected: the AI plays for them until they're back")}>🔌 {tr('ausente', 'away')} · 🤖</small>
            : <small className="bot-tag" title={tr('Jugador IA', 'AI player')}>🤖 {tr('IA', 'AI')}</small>)}
        </div>
        {!bot && <VoiceWave voice={voice ?? null} player={p.id} color={p.color} />}
        {!bot && <MicBadge voice={voice ?? null} player={p.id} me={me} color={p.color} />}
        {/* El dinero, en el color de su ficha (como el nombre). */}
        <span className="cash" style={{ color: ink(p.color) }}>{p.out ? tr('en bancarrota', 'bankrupt') : fmt(shownCash)}</span>
      </div>
      <div className="holdings">
        {!p.out && <Banknotes notes={shownNotes} />}
        <div className="hotel-tiles">
          {hotels.length === 0 && !p.out && <small className="no-land">{tr('Sin terrenos', 'No land')}</small>}
          {hotels.map((h) => {
            const st = state.hotels[h];
            const total = HOTELS[h].buildings.length;
            return (
              <button key={h} className="hotel-tile" data-hotel={h} onClick={() => onHotel(h)} title={HOTELS[h].name}>
                <img src={logoImage(h)} alt={HOTELS[h].name} />
                <span className="bars">
                  {Array.from({ length: total }, (_, i) => <i key={i} className={i < st.built ? 'on' : ''} />)}
                  {st.facilities && <i className="on fac" />}
                </span>
                <span className={`stars${stars(state, h) ? '' : ' plot'}`}>{stars(state, h) ? '★'.repeat(stars(state, h)) : tr('solar', 'plot')}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Los billetes que tiene el jugador, en montones por valor. */
export function Banknotes({ notes }: { notes: Notes }) {
  return (
    <div className="banknotes">
      {DENOMS.map((v) => {
        const n = notes[v];
        return (
          <div key={v} className={`pile${n === 0 ? ' empty' : ''}`} title={`${n} × ${fmt(v)}`}>
            {Array.from({ length: Math.max(1, Math.min(n, 4)) }, (_, i) => (
              <img key={i} src={moneyImage(v)} alt={String(v)} style={{ transform: `translate(${i * 5}%, ${-i * 9}%) rotate(${(i % 2 ? 1 : -1) * i * 2}deg)` }} />
            ))}
            {n > 0 && <span className="count">×{n}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function LogPanel({ log }: { log: string[] }) {
  return (
    <div className="panel log">
      {/* Lo último arriba; lo anterior, bajando con el scroll. */}
      {[...log].reverse().map((l, i) => <div key={log.length - i}>{L(l)}</div>)}
    </div>
  );
}

export function HotelModal({ hotel, state, onClose }: { hotel: HotelId; state: GameState; onClose: () => void }) {
  const def = HOTELS[hotel];
  const h = state.hotels[hotel];
  const owner = h.owner === null ? null : state.players[h.owner];
  const ref = useDialog<HTMLDivElement>(onClose);
  const status = h.owner === null
    ? tr('Terreno en venta: {price}', 'Land for sale: {price}', { price: fmt(def.land) })
    : h.built === 0
      ? tr('Solar de {who} (compra forzosa: {price})', '{who}\'s plot (forced purchase: {price})', { who: owner!.name, price: fmt(def.land / 2) })
      : [`${owner!.name}`, `${h.built}/${def.buildings.length} ${tr('edificios', 'buildings')}${h.facilities ? tr(' + zona recreativa', ' + leisure area') : ''}`,
        '★'.repeat(stars(state, hotel)), `${fmt(nightlyRate(state, hotel))} ${tr('por noche', 'per night')}`].filter(Boolean).join(' · ');
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box" ref={ref} role="dialog" aria-modal="true" aria-label={def.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <img src={logoImage(hotel)} alt={def.name} />
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        {/* El dueño, en el color de su ficha; la línea, en negrita. */}
        <p className="hotel-status"><Named players={state.players} text={status} />{h.built > 0 && !h.facilities && isComplete(state, hotel) ? ` · ${tr('zona recreativa', 'leisure area')}: ${fmt(def.facilities)}` : ''}</p>
        <div className="cards">
          <img src={cardImage(hotel, 'B')} alt={tr('Precios', 'Prices')} />
          <img src={cardImage(hotel, 'A')} alt={tr('Estancias', 'Stays')} />
        </div>
      </div>
    </div>
  );
}
