import { useEffect, useRef, useState } from 'react';
import { PLAYER_COLORS } from '../game/engine';
import { tr } from './i18n';

const PREF_KEY = 'hotel.color';

/** El último color que eligió quien usa este navegador (para proponérselo la próxima vez). */
export function preferredColor(): number | undefined {
  try {
    const n = Number(localStorage.getItem(PREF_KEY));
    return localStorage.getItem(PREF_KEY) !== null && Number.isInteger(n) && n >= 0 && n < PLAYER_COLORS.length ? n : undefined;
  } catch { return undefined; }
}
export function savePreferredColor(c: number) {
  try { localStorage.setItem(PREF_KEY, String(c)); } catch { /* sin almacenamiento */ }
}

/**
 * La bolita de color de un jugador; al pulsarla salen los 4 colores para elegir.
 * `holder(c)`: quién tiene ya ese color (o null). Con `swap`, se puede coger igualmente
 * (en local se intercambian); sin él, solo los libres (online).
 * Sin `onPick` es solo la bolita (el color de otro).
 */
export function ColorPicker({ value, holder, swap = false, onPick }: {
  value: number; holder: (c: number) => string | null; swap?: boolean; onPick?: (c: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!onPick) return <span className="dot" style={{ background: PLAYER_COLORS[value] }} />;
  return (
    <span className="color-picker" ref={ref}>
      <button type="button" className="color-current" style={{ '--c': PLAYER_COLORS[value] } as React.CSSProperties}
        onClick={() => setOpen((o) => !o)} aria-expanded={open} title={tr('Elegir color', 'Choose colour')} aria-label={tr('Elegir color', 'Choose colour')}>
        <span className="dot" style={{ background: PLAYER_COLORS[value] }} />
      </button>
      {open && (
        <span className="color-menu" role="menu">
          {PLAYER_COLORS.map((col, c) => {
            const who = c === value ? null : holder(c);
            const blocked = !!who && !swap;
            return (
              <button key={c} type="button" role="menuitemradio" aria-checked={c === value} disabled={blocked}
                className={`color-swatch${c === value ? ' on' : ''}${who ? ' taken' : ''}`} style={{ '--c': col } as React.CSSProperties}
                title={!who ? tr('Este color', 'This colour') : swap ? tr('Cambiárselo a {who}', 'Swap with {who}', { who }) : tr('Lo tiene {who}', '{who} has it', { who })}
                onClick={() => { setOpen(false); if (c !== value) onPick(c); }} />
            );
          })}
        </span>
      )}
    </span>
  );
}
