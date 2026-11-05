import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameState } from '../game/engine';
import { HOTEL_IDS, HOTELS, type HotelId } from '../game/hotels';
import { LAYOUT } from '../game/board';
import { reducedMotion } from './motion';
import { tr } from './i18n';
import { byHand, useByHand } from './playMode';
import { ghostCarry } from './Ghost';

// Colocar las piezas a mano: cada edificio que construyes (y la zona recreativa) aparece
// flotando sobre el tablero y lo llevas tú, arrastrándolo, hasta su sitio, que brilla.
// Se engancha solo al acercarlo; también vale tocarlo o tocar su sitio. La partida espera a que
// lo coloques. Las piezas de los rivales (y de la IA) vuelan solas a su sitio.
// Es solo lo que se ve: la partida ya las tiene construidas.

/** Una pieza por colocar: el edificio `index` del hotel, o su zona recreativa (`fac`). */
export interface Piece {
  key: string; hotel: HotelId; index: number | 'fac'; img?: string; manual: boolean;
  /** De un rival (persona online o IA): su puntero fantasma la lleva a su sitio. */
  ghost?: { by: number; color: string; name: string };
}

/** Lo que el tablero aún no pinta de cada hotel (sus piezas pendientes). */
export type Hidden = Partial<Record<HotelId, { buildings: number; fac: boolean }>>;

/** Vuelo de una pieza que va sola (o al soltarla cerca, el último tramo). */
const FLY_MS = 750;
const SNAP_MS = 160;
/** Lo que se ve flotando una pieza de un rival antes de volar a su sitio. */
const SHOW_MS = 450;

// --- A mano o solo: lo decide el modo de juego (playMode.ts: pausado o dinámico) -------
export const placeByHand = byHand;
export const usePlaceByHand = useByHand;

/**
 * Las piezas recién construidas que aún no están en el tablero. `mine(by)`: si la jugada
 * es de quien mira esta pantalla (sus piezas las coloca él; las de los demás, solas).
 */
export function usePendingPieces(view: GameState, settling: boolean, mine: (by: number) => boolean) {
  const hand = usePlaceByHand();
  const [pending, setPending] = useState<Piece[]>([]);
  const prev = useRef<Record<HotelId, { built: number; fac: boolean }> | null>(null);
  useEffect(() => {
    if (settling) return;
    const now = Object.fromEntries(HOTEL_IDS.map((h) => [h, { built: view.hotels[h].built, fac: view.hotels[h].facilities }])) as Record<HotelId, { built: number; fac: boolean }>;
    const before = prev.current;
    prev.current = now;
    if (!before) return; // al cargar la partida no hay nada que colocar
    const by = view.last?.by ?? view.current;
    const manual = hand && mine(by) && !reducedMotion();
    const p = view.players[by];
    const ghost = !mine(by) && p ? { by, color: p.color, name: p.name } : undefined;
    const fresh: Piece[] = [];
    for (const h of HOTEL_IDS) {
      for (let i = before[h].built; i < now[h].built; i++) {
        fresh.push({ key: `${h}:${i}:${view.log.length}`, hotel: h, index: i, img: LAYOUT.hotels[h].buildings[i]?.img, manual, ghost });
      }
      if (now[h].fac && !before[h].fac) fresh.push({ key: `${h}:fac:${view.log.length}`, hotel: h, index: 'fac', img: LAYOUT.hotels[h].facilities.img, manual, ghost });
    }
    setPending((p) => {
      // Lo que ya no existe (un hotel que cambia de manos con menos edificios…) sale de la cola.
      const kept = p.filter((x) => (x.index === 'fac' ? now[x.hotel].fac : x.index < now[x.hotel].built));
      return fresh.length || kept.length !== p.length ? [...kept, ...fresh] : p;
    });
  }, [view, settling]); // eslint-disable-line react-hooks/exhaustive-deps
  const hidden: Hidden = {};
  for (const p of pending) {
    const e = (hidden[p.hotel] ??= { buildings: 0, fac: false });
    if (p.index === 'fac') e.fac = true; else e.buildings++;
  }
  const done = (key: string) => setPending((p) => p.filter((x) => x.key !== key));
  return { pending, hidden, active: pending[0] ?? null, done };
}

type Pt = { x: number; y: number };
const slotOf = (key: string) => document.querySelector<HTMLElement>(`[data-slot="${CSS.escape(key)}"]`);
const centerOf = (r: DOMRect): Pt => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/**
 * La pieza que toca colocar, flotando sobre el centro del tablero. La tuya se arrastra
 * (o se toca su sitio); la de otro jugador vuela sola.
 */
export function PlacementLayer({ piece, onDone }: { piece: Piece | null; onDone: (key: string) => void }) {
  if (!piece) return null;
  // Dentro de la partida (no en <body>): así lleva tu puntero de color, como el resto.
  return createPortal(<Floating key={piece.key} piece={piece} onDone={onDone} />, document.querySelector('.game') ?? document.body);
}

function Floating({ piece, onDone }: { piece: Piece; onDone: (key: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; home: Pt } | null>(null);
  const pos = useRef<Pt>({ x: 0, y: 0 });
  const drag = useRef<{ id: number; dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const finished = useRef(false);
  const [near, setNear] = useState(false);
  const [dragging, setDragging] = useState(false);
  // (Al cargar el dibujo se sabe su alto: el aviso se recoloca debajo.)
  const [loaded, setLoaded] = useState(false);
  const [flying, setFlying] = useState(false);

  // Dónde flota (el centro del tablero) y de qué tamaño (el de su sitio, algo mayor).
  useLayoutEffect(() => {
    const board = document.querySelector('.board')?.getBoundingClientRect();
    const slot = slotOf(piece.key)?.getBoundingClientRect();
    if (!board || !slot) { onDone(piece.key); return; }
    const home = { x: board.left + board.width / 2, y: board.top + board.height * 0.46 };
    pos.current = home;
    // (Nunca diminuta: en el móvil el sitio mide poco y hay que poder cogerla con el dedo.)
    setSize({ w: Math.max(slot.width, 64), home });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const paint = (p: Pt, scale: number, ms = 0) => {
    const node = el.current;
    if (!node || !size) return;
    node.style.transition = ms ? `transform ${ms}ms cubic-bezier(.3,.7,.2,1)` : 'none';
    node.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${scale})`;
  };
  const target = () => { const s = slotOf(piece.key)?.getBoundingClientRect(); return s ? centerOf(s) : null; };
  /** La escala a la que la pieza mide lo mismo que su sitio (para aterrizar justo encima). */
  const fit = () => { const s = slotOf(piece.key)?.getBoundingClientRect(); return s && size ? s.width / size.w : 1; };
  const snapR = () => Math.max(56, (size?.w ?? 0) * 1.1);

  /** El puntero del rival la lleva: la pieza sigue a su mano y encoge hasta su tamaño. */
  const carry = async () => {
    if (finished.current || !size || !piece.ghost) return;
    const g = piece.ghost;
    const from = { ...pos.current };
    const startScale = 1.25;
    const ok = await ghostCarry(g.by, g.color, g.name, from, target, (p, t) => {
      pos.current = p;
      paint(p, startScale + (fit() - startScale) * t);
    });
    if (!ok) { land(FLY_MS); return; }
    if (finished.current) return;
    finished.current = true;
    setFlying(true);
    onDone(piece.key);
  };

  /** Lleva la pieza a su sitio y, al llegar, la planta en el tablero. */
  const land = (ms: number) => {
    if (finished.current) return;
    finished.current = true;
    setFlying(true);
    const t = target();
    if (!t) { onDone(piece.key); return; }
    pos.current = t;
    paint(t, fit(), ms);
    setTimeout(() => onDone(piece.key), ms);
  };

  useEffect(() => {
    if (!size) return;
    paint(size.home, piece.manual ? 1.35 : 1.25);
    // De otro jugador: se ve un momento y su puntero la coge y la lleva a su sitio (si no hay
    // puntero, vuela sola). La tuya («solas»), vuela; a mano, espera a que la coloques.
    const t = piece.manual ? undefined : setTimeout(() => {
      if (piece.ghost) void carry(); else land(FLY_MS);
    }, SHOW_MS);
    const slot = slotOf(piece.key);
    const tap = (e: Event) => { e.stopPropagation(); land(FLY_MS * 0.8); };
    if (piece.manual) slot?.addEventListener('click', tap);
    return () => { clearTimeout(t); slot?.removeEventListener('click', tap); };
  }, [size]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!size) return null;
  const down = (e: React.PointerEvent) => {
    if (!piece.manual || finished.current) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* sin captura: sigue igual */ }
    drag.current = { id: e.pointerId, dx: pos.current.x - e.clientX, dy: pos.current.y - e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // (Hasta que el dedo se mueve un poco, es un toque, no un arrastre.)
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    d.moved = true;
    const p = { x: e.clientX + d.dx, y: e.clientY + d.dy };
    pos.current = p;
    const t = target();
    const close = !!t && Math.hypot(t.x - p.x, t.y - p.y) < snapR();
    setNear(close);
    paint(p, close ? Math.max(fit(), 0.8) : 1.15);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    // Tocar la pieza (sin arrastrarla): va sola a su sitio.
    if (!d.moved && e.type === 'pointerup') { land(FLY_MS * 0.8); return; }
    const t = target();
    if (t && Math.hypot(t.x - pos.current.x, t.y - pos.current.y) < snapR()) land(SNAP_MS);
    else { pos.current = size.home; setNear(false); paint(size.home, 1.35, 380); }
  };

  // El aviso va aparte, debajo de la pieza (si fuera dentro, crecería con ella).
  const below = (el.current?.offsetHeight ?? size.w) * 1.35 / 2 + 12;
  return (
    <>
      <div ref={el} className={`piece-float${piece.manual ? ' manual' : ''}${dragging ? ' dragging' : ''}${near ? ' near' : ''}`}
        style={{ width: size.w }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        role={piece.manual ? 'button' : undefined} aria-label={piece.manual ? tr('Arrastra el edificio hasta su sitio', 'Drag the building to its place') : undefined}>
        {piece.img ? <img src={piece.img} alt="" draggable={false} onLoad={() => setLoaded(true)} /> : (
          // Sin dibujo todavía: el bloque provisional del edificio, con su color.
          <div className="building-ph" style={{ background: HOTELS[piece.hotel].color }}><span>{piece.index === 0 ? HOTELS[piece.hotel].name : Number(piece.index) + 1}</span></div>
        )}
      </div>
      {piece.manual && !dragging && !flying && (
        <span className="piece-hint" style={{ left: size.home.x, top: size.home.y + below }} data-loaded={loaded || undefined}>
          {tr('Arrástralo a su sitio', 'Drag it into place')}
        </span>
      )}
    </>
  );
}
