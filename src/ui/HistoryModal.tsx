import { useState } from 'react';
import { fmt, ink } from './assets';
import { clearHistory, loadHistory, totals } from './history';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { botName, getLang, tr } from './i18n';

const date = (t: number) => new Date(t).toLocaleString(({ es: 'es-ES', en: 'en-GB', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-BR' } as const)[getLang()], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Historial de partidas de este navegador: totales por jugador y últimas partidas. */
export function HistoryModal({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState(loadHistory);
  const ref = useDialog<HTMLDivElement>(onClose);
  const rows = totals(list);
  const record = list.reduce<{ amount: number; text: string } | null>((best, g) => {
    const b = g.biggestStay;
    return b && (!best || b.amount > best.amount)
      ? { amount: b.amount, text: tr('{who} pagó {price} a {owner} ({n} noches en el {hotel})', '{who} paid {price} to {owner} ({n} nights at the {hotel})', { who: b.payer, price: fmt(b.amount), owner: b.owner, n: b.nights, hotel: b.hotel }) }
      : best;
  }, null);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box history" ref={ref} role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="history-title">📊 {tr('Historial', 'History')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        {list.length === 0 ? (
          <p className="muted">{tr('Todavía no has terminado ninguna partida en este navegador.', "You haven't finished any game in this browser yet.")}</p>
        ) : (
          <div className="history-body">
            <table className="history-table">
              <thead><tr><th /><th>{tr('Partidas', 'Games')}</th><th>{tr('Victorias', 'Wins')}</th><th>{tr('% victorias', 'Win %')}</th><th>{tr('Cobrado en estancias', 'Earned from stays')}</th><th>{tr('Mejor patrimonio', 'Best net worth')}</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={`${t.bot}:${t.name}`}>
                    <td><span className="dot" style={{ background: t.color }} /> {t.bot ? botName(t.name) : t.name}{t.bot ? ' 🤖' : ''}</td>
                    <td>{t.games}</td>
                    <td>{t.wins}{t.wins ? ' 🏆' : ''}</td>
                    <td>{Math.round((100 * t.wins) / t.games)}%</td>
                    <td>{fmt(t.earned)}</td>
                    <td>{fmt(t.bestWorth)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {record && <p className="history-record">💸 {tr('Estancia récord', 'Record stay')}: {record.text}</p>}
            <h3>{tr('Últimas partidas', 'Recent games')}</h3>
            <ul className="history-games">
              {list.slice(0, 30).map((g) => (
                <li key={g.id}>
                  <span className="when">{g.mode === 'online' ? '🌐' : '🎲'} {date(g.at)}</span>
                  <span className="who">
                    {g.players.map((p, i) => (
                      <span key={i} className={p.won ? 'won' : ''} style={{ color: ink(p.color) }}>{p.won ? '🏆 ' : ''}{botName(p.name)}</span>
                    ))}
                  </span>
                  <span className="turns">{g.turns} {tr('turnos', 'turns')}</span>
                </li>
              ))}
            </ul>
            <button className="history-clear" onClick={() => { if (confirm(tr('¿Borrar todo el historial de este navegador?', 'Delete all the history in this browser?'))) { clearHistory(); setList([]); } }}>{tr('Borrar historial', 'Clear history')}</button>
          </div>
        )}
      </div>
    </div>
  );
}
