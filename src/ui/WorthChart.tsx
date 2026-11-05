import { fmt } from './assets';
import { tr } from './i18n';

/** Patrimonio de cada jugador turno a turno (una línea por jugador, en su color). */
export function WorthChart({ series, players }: { series: number[][]; players: { name: string; color: string }[] }) {
  if (series.length < 2) return null;
  const W = 520, H = 150, L = 46, B = 18, T = 8;
  const max = Math.max(1, ...series.flat());
  const x = (i: number) => L + (i / (series.length - 1)) * (W - L - 6);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const ticks = [0, 0.5, 1].map((k) => Math.round((max * k) / 500) * 500);
  return (
    <figure className="worth-chart">
      <figcaption>{tr('Patrimonio a lo largo de la partida', 'Net worth over the game')}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr('Gráfica del patrimonio de cada jugador por turno', "Chart of each player's net worth per turn")}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - 6} y1={y(v)} y2={y(v)} className="grid" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        <text x={L} y={H - 3}>{tr('inicio', 'start')}</text>
        <text x={W - 6} y={H - 3} textAnchor="end">{tr('turno', 'turn')} {series.length - 1}</text>
        {players.map((p, k) => (
          <polyline
            key={k}
            points={series.map((row, i) => `${x(i).toFixed(1)},${y(row[k] ?? 0).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={p.color}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
      </svg>
    </figure>
  );
}
