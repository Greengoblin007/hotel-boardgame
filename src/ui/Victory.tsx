import { useMemo, useState } from 'react';
import { HOTELS } from '../game/hotels';
import type { GameState } from '../game/engine';
import { bestHotel, netWorth } from '../game/stats';
import { WorthChart } from './WorthChart';
import { shareResult } from './shareImage';
import { fmt, ink, logoImage } from './assets';
import { Named } from './Named';
import { tr } from './i18n';
import { useDialog } from './useDialog';

/** Pantalla final: confeti, el ganador y las estadísticas de la partida. */
export function Victory({ state, onClose, actions }: {
  state: GameState;
  onClose: () => void;
  /** Botones de revancha / salida (dependen de si es local u online). */
  actions: React.ReactNode;
}) {
  const p = state.phase;
  const [sharing, setSharing] = useState(false);
  const winner = p.t === 'over' ? state.players[p.winner] : null;
  const ref = useDialog<HTMLDivElement>(onClose);

  const confetti = useMemo(() => {
    const colors = [...state.players.map((pl) => pl.color), '#ffd23f', '#ffffff'];
    return Array.from({ length: 90 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 3,
      dur: 3 + Math.random() * 3,
      size: 6 + Math.random() * 8,
      color: colors[i % colors.length],
      spin: Math.random() < 0.5 ? -1 : 1,
    }));
  }, [state.players]);

  if (!winner) return null;
  const st = state.stats;
  const worth = (id: number) => netWorth(state, id);
  const top = bestHotel(state);
  const best = top && { h: top.hotel, v: top.income };
  const big = st?.biggestStay;
  const firstOut = st?.outOrder[0];

  return (
    <div className="victory">
      <div className="confetti" aria-hidden>
        {confetti.map((c, i) => (
          <i key={i} style={{
            left: `${c.left}%`, width: c.size, height: c.size * 0.45, background: c.color,
            animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, '--spin': c.spin,
          } as React.CSSProperties} />
        ))}
      </div>
      <div className="victory-box" ref={ref} role="dialog" aria-modal="true" aria-labelledby="victory-title">
        <div className="victory-trophy">🏆</div>
        <h1 id="victory-title" className="victory-title" style={{ '--pc': winner.color } as React.CSSProperties}>{tr('¡{who} gana!', '{who} wins!', { who: winner.name })}</h1>
        <p className="victory-sub">{tr('Patrimonio final', 'Final net worth')}: {fmt(worth(winner.id))} · {state.turn} {tr('turnos', 'turns')}</p>

        <div className="victory-highlights">
          {best && best.v > 0 && (
            <div className="hl">
              <img src={logoImage(best.h)} alt="" />
              <span>{tr('Hotel más rentable', 'Most profitable hotel')}</span>
              <b>{HOTELS[best.h].name}: {fmt(best.v)}</b>
            </div>
          )}
          {big && (
            <div className="hl">
              <span className="hl-icon">💸</span>
              <span>{tr('Estancia más cara', 'Most expensive stay')}</span>
              <b><Named players={state.players} text={tr('{who} pagó {price} a {owner}', '{who} paid {price} to {owner}', { who: state.players[big.payer].name, price: fmt(big.amount), owner: state.players[big.owner].name })} /></b>
              <small>{big.nights} {big.nights === 1 ? tr('noche', 'night') : tr('noches', 'nights')} {tr('en el', 'at the')} {HOTELS[big.hotel].name}</small>
            </div>
          )}
          {firstOut !== undefined && (
            <div className="hl">
              <span className="hl-icon">📉</span>
              <span>{tr('Primera bancarrota', 'First to go bankrupt')}</span>
              <b style={{ color: ink(state.players[firstOut].color) }}>{state.players[firstOut].name}</b>
            </div>
          )}
        </div>

        {st?.worth && <WorthChart series={st.worth} players={state.players} />}

        {st && (
          <div className="victory-table-wrap">
          <table className="victory-table">
            <thead>
              <tr><th /><th>{tr('Cobrado en estancias', 'Earned from stays')}</th><th>{tr('Pagado en estancias', 'Paid for stays')}</th><th className="opt">{tr('Banco', 'Bank')}</th><th className="opt">{tr('Seises', 'Sixes')}</th></tr>
            </thead>
            <tbody>
              {state.players.map((pl) => (
                <tr key={pl.id} className={pl.id === winner.id ? 'win' : pl.out ? 'out' : ''}>
                  <td><span className="dot" style={{ background: pl.color }} /> <span style={{ color: ink(pl.color) }}>{pl.name}</span></td>
                  <td>{fmt(st.stayEarned[pl.id] ?? 0)}</td>
                  <td>{fmt(st.stayPaid[pl.id] ?? 0)}</td>
                  <td className="opt">{fmt(st.bankBonus[pl.id] ?? 0)}</td>
                  <td className="opt">{st.sixes[pl.id] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}

        <div className="victory-actions">
          {actions}
          <button className="big secondary" disabled={sharing} onClick={async () => { setSharing(true); try { await shareResult(state); } catch { /* sin compartir */ } finally { setSharing(false); } }}>
            {sharing ? tr('Preparando…', 'Preparing…') : `📤 ${tr('Compartir', 'Share')}`}
          </button>
          <button className="big secondary" onClick={onClose}>{tr('Ver el tablero', 'See the board')}</button>
        </div>
      </div>
    </div>
  );
}
