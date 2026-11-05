import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { tr } from './i18n';

/** 7:05 o, pasada la hora, 1:07:05. */
export function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/**
 * Cuánto llevamos de partida, en la cabecera. Se para al terminar.
 * (Las partidas guardadas antes de que existiera no saben cuándo empezaron: no se muestra.)
 */
export function GameClock({ startedAt, endedAt }: { startedAt?: number; endedAt?: number }) {
  const [, tick] = useState(0);
  // Se repinta justo al cambiar de segundo (contado desde el inicio): con un intervalo
  // suelto de 1 s, a veces se saltaba un número y parecía que el reloj corría.
  useEffect(() => {
    if (!startedAt || endedAt) return;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      tick((n) => n + 1);
      t = setTimeout(next, 1000 - ((Date.now() - startedAt) % 1000) + 15);
    };
    t = setTimeout(next, 1000 - ((Date.now() - startedAt) % 1000) + 15);
    return () => clearTimeout(t);
  }, [startedAt, endedAt]);
  if (!startedAt) return null;
  const text = formatDuration((endedAt ?? Date.now()) - startedAt);
  return (
    <span className={`game-clock${endedAt ? ' ended' : ''}`} title={tr('Tiempo de partida', 'Game time')} aria-label={`${tr('Tiempo de partida', 'Game time')}: ${text}`}>
      <Icon name="clock" size={15} /> {text}
    </span>
  );
}
