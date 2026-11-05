import { useEffect, useState } from 'react';

const MAX = 3;

/**
 * Zoom del tablero en pantallas táctiles: pellizco con dos dedos, arrastre con uno
 * cuando está ampliado y doble toque para ampliar/volver. Mueve el `.board` con un
 * transform (sin repintar React); con el zoom a 1 el dedo desplaza la página como siempre.
 * Devuelve si está ampliado y cómo volver al tamaño normal.
 */
export function usePinchZoom(host: React.RefObject<HTMLElement>) {
  const [zoomed, setZoomed] = useState(false);
  const [resetFn, setResetFn] = useState<() => void>(() => () => {});

  useEffect(() => {
    const el = host.current;
    const board = el?.querySelector<HTMLElement>('.board');
    if (!el || !board) return;
    let s = 1, tx = 0, ty = 0;
    let start: { d: number; mx: number; my: number; s: number; tx: number; ty: number } | null = null;
    let pan: { x: number; y: number; tx: number; ty: number } | null = null;
    let moved = false;
    let lastTap = 0;

    const apply = () => {
      const w = el.clientWidth, h = el.clientHeight;
      s = Math.min(MAX, Math.max(1, s));
      tx = Math.min(0, Math.max(w - w * s, tx));
      ty = Math.min(0, Math.max(h - h * s, ty));
      board.style.transformOrigin = '0 0';
      board.style.transform = s === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${s})`;
      setZoomed(s > 1);
    };
    const local = (t: Touch) => { const r = el.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
    // Amplía manteniendo quieto el punto (x, y) del contenedor.
    const zoomAt = (ns: number, x: number, y: number, from = { s, tx, ty }) => {
      const k = ns / from.s;
      s = ns; tx = x - (x - from.tx) * k; ty = y - (y - from.ty) * k;
      apply();
    };

    // Los toques sobre ventanas encima del tablero (subasta, consejos, botón de zoom) son suyos.
    const onOverlay = (e: TouchEvent) => !!(e.target as Element | null)?.closest?.('.auction-stage, .tip, .zoom-reset');
    const onStart = (e: TouchEvent) => {
      if (onOverlay(e)) { start = null; pan = null; lastTap = 0; return; }
      moved = false;
      if (e.touches.length === 2) {
        const a = local(e.touches[0]), b = local(e.touches[1]);
        start = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s, tx, ty };
        pan = null;
      } else if (e.touches.length === 1 && s > 1) {
        const p = local(e.touches[0]);
        pan = { x: p.x, y: p.y, tx, ty };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && start) {
        e.preventDefault();
        const a = local(e.touches[0]), b = local(e.touches[1]);
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        zoomAt(start.s * (d / start.d), start.mx, start.my, start);
        tx += mx - start.mx; ty += my - start.my;
        apply();
        moved = true;
      } else if (e.touches.length === 1 && pan && s > 1) {
        e.preventDefault();
        const p = local(e.touches[0]);
        tx = pan.tx + p.x - pan.x; ty = pan.ty + p.y - pan.y;
        if (Math.hypot(p.x - pan.x, p.y - pan.y) > 6) moved = true;
        apply();
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (onOverlay(e)) return;
      if (e.touches.length < 2) start = null;
      if (e.touches.length === 0) {
        pan = null;
        // Doble toque: amplía al doble donde se toca, o vuelve al tamaño normal.
        const now = Date.now();
        if (!moved && e.changedTouches.length === 1 && now - lastTap < 300) {
          const p = local(e.changedTouches[0]);
          if (s > 1) { s = 1; tx = 0; ty = 0; apply(); } else zoomAt(2, p.x, p.y);
          lastTap = 0;
          e.preventDefault();
        } else lastTap = now;
      }
    };
    // Un arrastre no debe acabar en clic (abrir un hotel sin querer).
    const onClick = (e: MouseEvent) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: false });
    el.addEventListener('click', onClick, true);
    setResetFn(() => () => { s = 1; tx = 0; ty = 0; apply(); });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('click', onClick, true);
    };
  }, [host]);

  return { zoomed, reset: resetFn };
}
