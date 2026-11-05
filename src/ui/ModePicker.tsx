import { setPlayMode, usePlayMode } from './playMode';
import { tr } from './i18n';
import { setSpeed, useSpeed, type Speed } from './timing';

const SPEEDS: [Speed, () => string][] = [
  ['slow', () => `🐢 ${tr('Lenta', 'Slow')}`],
  ['normal', () => tr('Normal', 'Normal')],
  ['fast', () => `🐇 ${tr('Rápida', 'Fast')}`],
];

/** Elegir el modo de juego: pausado (pagos, cambio y piezas a mano) o dinámico (todo solo). */
export function ModePicker() {
  const mode = usePlayMode();
  const speed = useSpeed();
  return (
    <div className="mode-picker">
      <div className="mode-rows">
      <div className="mode-row" role="radiogroup" aria-label={tr('Modo de juego', 'Game mode')}>
        <span className="mode-label">{tr('Modo de juego', 'Game mode')}</span>
        <button role="radio" aria-checked={mode === 'paused'} className={mode === 'paused' ? 'on' : ''} onClick={() => setPlayMode('paused')}>
          ⏸ {tr('Pausado', 'Paused')}
        </button>
        <button role="radio" aria-checked={mode === 'dynamic'} className={mode === 'dynamic' ? 'on' : ''} onClick={() => setPlayMode('dynamic')}>
          ⚡ {tr('Dinámico', 'Dynamic')}
        </button>
      </div>
      {/* Qué supone el modo elegido: justo debajo de él (no tras la velocidad). */}
      <p className="mode-desc">{mode === 'paused'
        ? tr('Pagas eligiendo tus billetes, devuelves el cambio, colocas tus edificios y entradas y recoges lo del Banco.', 'You pay choosing your banknotes, give change back, place your buildings and entrances and collect from the Bank.')
        : tr('Pagos, cambio, edificios y cobros van solos: la partida corre más.', 'Payments, change, buildings and collecting are automatic: the game runs faster.')}</p>
      {/* La velocidad de las animaciones (dado, coche, billetes, punteros de los rivales). */}
      <div className="mode-row" role="radiogroup" aria-label={tr('Velocidad de las animaciones', 'Animation speed')}>
        <span className="mode-label">{tr('Velocidad', 'Speed')}</span>
        {SPEEDS.map(([s, label]) => (
          <button key={s} role="radio" aria-checked={speed === s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{label()}</button>
        ))}
      </div>
      </div>
    </div>
  );
}
