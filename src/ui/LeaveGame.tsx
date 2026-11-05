import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from './i18n';
import { useDialog } from './useDialog';
import { Icon } from './Icon';
import { overlayRoot } from './overlays';

/**
 * Botón rojo «Abandonar partida»: pide confirmación y la IA pasa a jugar en ese asiento,
 * con su dinero y sus hoteles. En local se eligen quiénes abandonan (uno o varios: todos están
 * en la misma pantalla); online, abandona este jugador. Si con ellos se van todas las personas
 * de una partida local (`ends`), no hay nadie para quien seguir: la partida se termina y se descarta.
 */
export function LeaveGameButton({ players, onLeave, self = false, ends }: {
  /** Jugadores que pueden abandonar (los humanos que siguen en la partida). */
  players: { id: number; name: string; color: string }[];
  onLeave: (ids: number[]) => void;
  /** Abandona quien mira la pantalla (online): el texto le habla de tú. */
  self?: boolean;
  /** ¿Se acaba la partida si abandonan estos jugadores? (local: no queda ninguna persona). */
  ends?: (ids: number[]) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<number[]>([]);
  useEffect(() => {
    if (!open) return;
    setWho(players.length === 1 ? [players[0].id] : []);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (players.length === 0) return null;
  const chosen = players.filter((p) => who.includes(p.id));
  const toggle = (id: number) => setWho((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  const endsAll = chosen.length > 0 && !!ends?.(chosen.map((p) => p.id));
  return (
    <>
      <button className="leave-btn" onClick={() => setOpen(true)} title={tr('Abandonar la partida: la IA seguirá en tu lugar', 'Leave the game: the AI will take your place')}>
        <Icon name="exit" size={17} /><span className="leave-label">{tr('Abandonar', 'Leave')}<span className="long"> {tr('partida', 'game')}</span></span>
      </button>
      {/* Fuera de la barra de arriba (en <body>): si no, heredaría su letra y su «no partir líneas». */}
      {open && createPortal(
        <Dialog onClose={() => setOpen(false)}>
            <div className="modal-head">
              <h2 id="leave-title">🏳️ {tr('Abandonar partida', 'Leave game')}</h2>
              <button className="icon-btn modal-close" onClick={() => setOpen(false)} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
            </div>
            {players.length > 1 && (
              <>
                <p>{tr('¿Quién abandona? (puedes marcar varios)', 'Who is leaving? (you can pick several)')}</p>
                <div className="leave-who">
                  {players.map((p) => (
                    <button key={p.id} className={who.includes(p.id) ? 'selected' : ''} aria-pressed={who.includes(p.id)} style={{ '--pc': p.color } as React.CSSProperties} onClick={() => toggle(p.id)}>
                      <span className="dot" style={{ background: p.color }} /> {p.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="muted">
              {endsAll
                ? tr('No queda nadie más jugando: la partida termina y se descarta (no podrás continuarla). Para dejarla a medias, usa «Menú».',
                  "Nobody else is playing: the game ends and is discarded (you won't be able to continue it). To leave it half-way, use “Menu”.")
                : self
                ? tr('Una IA seguirá jugando en tu lugar con tu dinero y tus hoteles, así que la partida continúa para los demás. No podrás volver a este asiento.',
                  "An AI will keep playing in your place with your money and hotels, so the game goes on for everyone else. You won't be able to return to this seat.")
                : chosen.length > 1
                ? tr('La IA seguirá jugando en su lugar, cada uno con su dinero y sus hoteles, así que la partida continúa para los demás.',
                  'The AI will keep playing in their places, each with their own money and hotels, so the game goes on for everyone else.')
                : tr('Una IA seguirá jugando en su lugar con su dinero y sus hoteles, así que la partida continúa para los demás.',
                  'An AI will keep playing in their place with their money and hotels, so the game goes on for everyone else.')}
            </p>
            <div className="leave-actions">
              <button className="big secondary" onClick={() => setOpen(false)}>{tr('Seguir jugando', 'Keep playing')}</button>
              <button className="big danger" disabled={!chosen.length} onClick={() => { if (chosen.length) { onLeave(chosen.map((p) => p.id)); setOpen(false); } }}>
                {!chosen.length ? tr('Elige un jugador', 'Choose a player') : self || endsAll ? tr('Abandonar', 'Leave')
                  : chosen.length === 1 ? tr('Abandonar ({who})', 'Leave ({who})', { who: chosen[0].name })
                  : tr('Abandonar ({n} jugadores)', 'Leave ({n} players)', { n: chosen.length })}
              </button>
            </div>
        </Dialog>,
        overlayRoot(),
      )}
    </>
  );
}

function Dialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box leave" ref={ref} role="dialog" aria-modal="true" aria-labelledby="leave-title" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
