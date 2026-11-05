import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BOARD_PX, entranceSlot } from '../game/board';
import type { HotelId } from '../game/hotels';
import { tr } from './i18n';

// Poner una entrada arrastrando la pieza: al elegir el hotel, una entrada dorada (como las
// piezas del juego) flota sobre el tablero; al acercarla a un hueco libre se engancha a él
// (se coloca encima y gira como él) y, al soltarla ahí, queda puesta. Tocar el hueco sigue
// valiendo. Los rivales la llevan con su puntero (Ghost.tsx: carryEntrance).

type Pt = { x: number; y: number };
/** Un hueco en la pantalla: su centro y su ángulo (grados). */
export interface SlotOnScreen { space: number; x: number; y: number; angle: number }

/** Tamaño de la pieza en la pantalla: la media de los huecos (y nunca menor que un dedo). */
export function pieceSize(hotel: HotelId, spaces: number[]) {
  const board = document.querySelector('.board')?.getBoundingClientRect();
  const k = board ? board.width / BOARD_PX : 1;
  const slots = spaces.map((s) => entranceSlot(s, hotel)).filter((s): s is NonNullable<typeof s> => !!s);
  const len = slots.length ? slots.reduce((a, s) => a + s.len, 0) / slots.length : 90;
  const thick = slots.length ? slots.reduce((a, s) => a + s.thick, 0) / slots.length : 28;
  const w = Math.max(48, len * k), h = Math.max(16, thick * k);
  return { w, h, onBoard: { w: len * k, h: thick * k } };
}

/** Dónde están en la pantalla los huecos de esas casillas para ese hotel. */
export function slotsOnScreen(hotel: HotelId, spaces: number[]): SlotOnScreen[] {
  const board = document.querySelector('.board')?.getBoundingClientRect();
  if (!board) return [];
  const k = board.width / BOARD_PX;
  return spaces.flatMap((space) => {
    const s = entranceSlot(space, hotel);
    return s ? [{ space, x: board.left + s.x * k, y: board.top + s.y * k, angle: s.angle }] : [];
  });
}

/** Donde flota la pieza antes de cogerla: sobre el centro del tablero. */
export function pieceHome(): Pt | null {
  const b = document.querySelector('.board')?.getBoundingClientRect();
  return b ? { x: b.left + b.width / 2, y: b.top + b.height * 0.46 } : null;
}

/** El ángulo más corto para pasar de `a` a `b` (una pieza da igual 0° que 180°). */
export function nearAngle(a: number, b: number) {
  let d = ((b - a) % 180 + 180) % 180;
  if (d > 90) d -= 180;
  return a + d;
}

/** La pieza (para el puntero de un rival): un elemento suelto que se mueve a mano. */
export function makePieceEl(w: number, h: number): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'entrance-piece ghosted';
  el.innerHTML = `<span class="bar" style="width:${w}px;height:${h}px"></span>`;
  return el;
}

export function EntranceDrag({ hotel, spaces, onPlace }: { hotel: HotelId; spaces: number[]; onPlace: (space: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ w: number; h: number; onBoard: { w: number; h: number }; home: Pt } | null>(null);
  const pos = useRef<Pt>({ x: 0, y: 0 });
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [snap, setSnap] = useState<number | null>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const home = pieceHome();
    if (!home) return;
    setGeo({ ...pieceSize(hotel, spaces), home });
    pos.current = home;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const paint = (p: Pt, angle: number, scale: number, ms = 0) => {
    const node = el.current;
    if (!node) return;
    node.style.transition = ms ? `transform ${ms}ms cubic-bezier(.3,.7,.2,1)` : 'none';
    node.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
  };
  useEffect(() => { if (geo) paint(geo.home, -8, 1.2); }, [geo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Los huecos encendidos: la pieza marca el que tiene más cerca.
  useEffect(() => {
    document.querySelectorAll('.entrance-candidate.snap').forEach((n) => n.classList.remove('snap'));
    if (snap !== null) document.querySelector(`[data-ghost="slot-${snap}"]`)?.classList.add('snap');
    return () => { document.querySelectorAll('.entrance-candidate.snap').forEach((n) => n.classList.remove('snap')); };
  }, [snap]);

  if (!geo) return null;
  const snapR = Math.max(56, geo.w * 0.9);
  const nearest = (p: Pt) => {
    let best: SlotOnScreen | null = null, bd = Infinity;
    for (const s of slotsOnScreen(hotel, spaces)) {
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best && bd < snapR ? best : null;
  };
  // Encima de un hueco: del tamaño justo del hueco y girada como él.
  const fit = () => geo.onBoard.w / geo.w;

  const down = (e: React.PointerEvent) => {
    if (done.current) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
    drag.current = { id: e.pointerId, dx: pos.current.x - e.clientX, dy: pos.current.y - e.clientY };
    setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const p = { x: e.clientX + d.dx, y: e.clientY + d.dy };
    pos.current = p;
    const s = nearest(p);
    setSnap(s?.space ?? null);
    // Cerca de un hueco, el imán: se pone encima y gira como él.
    if (s) paint({ x: s.x, y: s.y }, nearAngle(0, s.angle), fit(), 90);
    else paint(p, 0, 1.1);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    const s = nearest(pos.current);
    setSnap(null);
    if (s) {
      done.current = true;
      paint({ x: s.x, y: s.y }, nearAngle(0, s.angle), fit(), 120);
      setTimeout(() => onPlace(s.space), 130);
    } else {
      pos.current = geo.home;
      paint(geo.home, -8, 1.2, 380);
    }
  };

  return createPortal(
    <>
      <div ref={el} className={`entrance-piece${dragging ? ' dragging' : ''}${snap !== null ? ' snapped' : ''}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        role="button" aria-label={tr('Arrastra la entrada hasta un hueco', 'Drag the entrance to a slot')}>
        <span className="bar" style={{ width: geo.w, height: geo.h }} />
      </div>
      {/* (El aviso, aparte: dentro giraría con la pieza.) */}
      {!dragging && !done.current && (
        <span className="piece-hint" style={{ left: geo.home.x, top: geo.home.y + geo.h * 1.2 / 2 + 14 }}>{tr('Arrástrala a un hueco', 'Drag it to a slot')}</span>
      )}
    </>,
    document.querySelector('.game') ?? document.body,
  );
}
