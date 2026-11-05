import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SPACES } from '../game/board';
import { isComplete, landPrice, ownedHotels, type GameState } from '../game/engine';
import { HOTELS, type HotelId } from '../game/hotels';
import { cardImage, logoImage } from './assets';
import { tr } from './i18n';
import { Icon } from './Icon';
import { useMedia, PHONE_PORTRAIT } from './useMedia';
import type { BuildPick, EntrancePick } from './ActionPanel';

// La tarjeta del hotel (el escaneo), sin pedirla, cuando ayuda a decidir o a entender un cobro:
// al alojarse en un hotel ajeno (la cara de estancias), al pedir el permiso de obra, al comprar
// terreno, la zona recreativa o una entrada, y en las subastas (la cara de precios).
// En el escritorio va en miniatura encima del registro de jugadas (a su derecha; online, a su
// izquierda, para no tapar el chat): un clic la amplía y otro la devuelve a miniatura. Se va sola
// al acabar ese paso. Si ahí no cabe (registro plegado, tableta en vertical) y en el móvil, solo un
// botón «Ver tarjeta» (así no tapa el dinero de los jugadores); al pulsarlo, sale centrada en la
// columna de la derecha, bajo el panel del turno, y se puede arrastrar (las siguientes salen donde
// se dejó) o abrir entera.

// --- Ajuste: tarjetas automáticas o solo al pulsar (se recuerda en este navegador) ------------

const KEY = 'hotel.cardPeek';
let auto = (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
const subs = new Set<() => void>();
export function setCardPeek(on: boolean) {
  auto = on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* sin almacenamiento */ }
  subs.forEach((f) => f());
}
export const useCardPeek = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => auto);

// --- Qué enseñar -----------------------------------------------------------------------------

/** Lo que importa de la tarjeta de precios en cada ocasión. */
export type Focus = 'land' | 'entrance' | 'facilities' | 'built' | { from: number; count: number };
export type Peek =
  | { kind: 'stay'; hotel: HotelId; nights?: number }
  | { kind: 'prices'; hotels: HotelId[]; focus: Focus };

interface PeekInput {
  state: GameState;
  canAct: boolean;
  buildPick: BuildPick | null;
  pick: EntrancePick | null;
}

/** La tarjeta que toca enseñar ahora (o null) y una clave que cambia con cada ocasión. */
export function usePeek({ state, canAct, buildPick, pick }: PeekInput): { peek: Peek | null; key: string } {
  // La estancia sigue a la vista después de tirar las noches (con la casilla que ha salido),
  // hasta que acaba el turno.
  const stay = useRef<{ hotel: HotelId; turn: number } | null>(null);
  const p = state.phase;
  if (p.t === 'stay') stay.current = { hotel: p.hotel, turn: state.turn };
  else if (stay.current && stay.current.turn !== state.turn) stay.current = null;

  const me = state.players[state.current];
  const space = SPACES[me.pos];
  const turn = `${state.turn}:${state.current}`;

  // En las subastas, la ve todo el que juega (puja quien no tiene el turno).
  if (p.t === 'auction') return { peek: { kind: 'prices', hotels: [p.hotel], focus: 'built' }, key: `${turn}:auction:${p.hotel}` };
  if (!canAct) return { peek: null, key: '' };

  if (p.t === 'stay') return { peek: { kind: 'stay', hotel: p.hotel }, key: `${turn}:stay` };
  if (p.t === 'townHall') {
    const hotels = pick ? [pick.hotel] : p.hotels;
    if (hotels.length <= 2) return { peek: { kind: 'prices', hotels, focus: 'entrance' }, key: `${turn}:entrance` };
  }
  if (p.t === 'action' && !p.done) {
    if (space.kind === 'buy') {
      const hotels = [space.inner, space.outer].filter((h): h is HotelId => !!h && landPrice(state, me.id, h) !== null);
      if (hotels.length) return { peek: { kind: 'prices', hotels, focus: 'land' }, key: `${turn}:buy` };
    }
    if (space.kind === 'build' && buildPick) {
      const from = state.hotels[buildPick.hotel].built;
      return { peek: { kind: 'prices', hotels: [buildPick.hotel], focus: { from, count: buildPick.count } }, key: `${turn}:build` };
    }
    if (space.kind === 'freeEntrance') {
      const mine = ownedHotels(state, me.id).filter((h) => state.hotels[h].built > 0);
      const hotels = pick ? [pick.hotel] : mine;
      if (hotels.length && hotels.length <= 2) return { peek: { kind: 'prices', hotels, focus: 'entrance' }, key: `${turn}:entrance` };
    }
  }
  // La zona recreativa, cuando se ofrece y llega el dinero (si no, no hay nada que decidir).
  const permitDone = p.t === 'action' && (p.done || space.kind !== 'build'
    || !ownedHotels(state, me.id).some((h) => state.hotels[h].boughtTurn !== state.turn && !isComplete(state, h)));
  if (p.t === 'action' && permitDone) {
    const fac = ownedHotels(state, me.id).filter((h) => isComplete(state, h) && !state.hotels[h].facilities && me.cash >= HOTELS[h].facilities);
    if (fac.length) return { peek: { kind: 'prices', hotels: fac.slice(0, 2), focus: 'facilities' }, key: `fac:${fac.join()}` };
  }
  // Después de tirar las noches, la estancia (con la casilla que ha salido) hasta que acaba el turno.
  if (p.t === 'action' && stay.current && state.lastRoll?.kind === 'nights') {
    return { peek: { kind: 'stay', hotel: stay.current.hotel, nights: state.lastRoll.value }, key: `${turn}:stay` };
  }
  return { peek: null, key: '' };
}

// --- La miniatura ----------------------------------------------------------------------------

interface Props { peek: Peek | null; peekKey: string; onOpen: (h: HotelId) => void }

const CARD_RATIO = 448 / 598; // ancho / alto de los escaneos
const GAP = 10;

type Area = { left: number; top: number; width: number; height: number };

/**
 * Dónde van. En el escritorio, en miniatura encima del registro de jugadas, a la derecha (lo
 * tapan, sin estrecharlo); online, a la izquierda (a la derecha está el chat, que no se tapa). Si no
 * caben ahí, en el hueco de la columna de la derecha bajo el panel del turno. Se mide al
 * abrirse y cada vez que cambia de tamaño la ventana o el registro.
 */
function useArea(active: boolean, key: string, n: number) {
  const [area, setArea] = useState<(Area & { dock?: { h: number; w: number; top: number; left: boolean; edge: number } }) | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const log = document.querySelector<HTMLElement>('.side .log');
    const measure = () => {
      const side = document.querySelector('.side')?.getBoundingClientRect();
      const turn = document.querySelector('.turn-box')?.getBoundingClientRect();
      if (!side || !turn) { setArea(null); return; }
      // Junto al registro: lo más altas que quepan, sin pasar de la mitad de su ancho (online,
      // con el chat al lado, el registro es estrecho: pueden ser más pequeñas, se amplían).
      const r = log?.getBoundingClientRect();
      const chat = !!log?.closest('.log-chat');
      // (Con 3 o 4 jugadores en un portátil el registro es bajo: la miniatura, más pequeña.)
      if (r && r.width >= (chat ? 300 : 520) && r.height >= 100) {
        const room = r.width * 0.5 - GAP * (n + 1);
        const h = Math.min(r.height - 2 * GAP, 300, room / n / CARD_RATIO);
        if (h >= 80) {
          const w = n * h * CARD_RATIO + GAP * (n - 1);
          // `edge`: hasta dónde pueden crecer a lo ancho al ampliarlas (el borde de la columna).
          setArea({ left: chat ? r.left + GAP : r.right - w - GAP, top: r.top + GAP, width: w, height: r.height - 2 * GAP,
            dock: { h, w, top: turn.bottom + GAP, left: chat, edge: chat ? side.right - GAP : side.left + GAP } });
          return;
        }
      }
      const top = turn.bottom + GAP;
      setArea({ left: side.left, top, width: side.width, height: Math.max(0, side.bottom - top) });
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = log ? new ResizeObserver(measure) : null;
    if (log) ro?.observe(log);
    return () => { window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, [active, key, n]);
  return area;
}

// Dónde se dejó la tarjeta (desplazamiento desde su sitio), para las siguientes: la del centro
// y la miniatura del registro, cada una por su lado. (Clave nueva para la del centro: la anterior
// podía guardar posiciones de un arrastre enganchado.)
const POS_KEY = 'hotel.cardPeekPos2';
const DOCK_POS_KEY = 'hotel.cardPeekDockPos';
type Offset = { x: number; y: number };
const lastOffset = new Map<string, Offset>();
const loadOffset = (key: string): Offset => {
  const known = lastOffset.get(key);
  if (known) return known;
  try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); if (Number.isFinite(v?.x) && Number.isFinite(v?.y)) return v; } catch { /* sin almacenamiento */ }
  return { x: 0, y: 0 };
};
const keepOffset = (key: string, o: Offset) => {
  lastOffset.set(key, o);
  try { localStorage.setItem(key, JSON.stringify(o)); } catch { /* sin almacenamiento */ }
};

/**
 * Arrastrar las tarjetas con el ratón o el dedo. Un toque sin moverse sigue siendo un clic; un
 * doble clic la devuelve a su sitio.
 */
function useDrag(key: string) {
  const [off, setOff] = useState<Offset>(() => loadOffset(key));
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; from: Offset; box: DOMRect; moved: boolean } | null>(null);
  const moved = useRef(false);
  // Siempre dentro de la ventana (al menos 60 px a la vista), también si se achica.
  const clamp = (o: Offset, box: DOMRect, from: Offset): Offset => {
    const keep = 60;
    const bx = box.left - from.x, by = box.top - from.y; // caja sin desplazar
    return {
      x: Math.min(innerWidth - keep - bx, Math.max(keep - box.width - bx, o.x)),
      y: Math.min(innerHeight - keep - by, Math.max(-by, o.y)),
    };
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest('.peek-close')) return;
    drag.current = { x: e.clientX, y: e.clientY, from: off, box: e.currentTarget.getBoundingClientRect(), moved: false };
    moved.current = false;
  };
  // Al soltar en cualquier sitio (también fuera de la tarjeta, o si ha desaparecido entre
  // medias) se acaba el arrastre: si no, se quedaba enganchada y se movía sola con el ratón.
  useEffect(() => {
    const end = () => { if (drag.current && !drag.current.moved) drag.current = null; };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  }, []);
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // Sin el botón pulsado no hay arrastre.
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) { drag.current = null; return; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) { d.moved = true; moved.current = true; setDragging(true); e.currentTarget.setPointerCapture(e.pointerId); }
    setOff(clamp({ x: d.from.x + dx, y: d.from.y + dy }, d.box, d.from));
  };
  const onPointerUp = () => {
    if (drag.current?.moved) setOff((o) => { keepOffset(key, o); return o; });
    drag.current = null;
    setDragging(false);
  };
  const onDoubleClick = () => { const home = { x: 0, y: 0 }; setOff(home); keepOffset(key, home); };
  // Tras arrastrar no se abre la tarjeta entera (el clic llega al soltar).
  const onClickCapture = (e: React.MouseEvent) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; } };
  return { off, dragging, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture, onDoubleClick } };
}

export function CardPeek({ peek, peekKey, onOpen }: Props) {
  const on = useCardPeek();
  const phone = useMedia(PHONE_PORTRAIT);
  // Cerrada a mano: no vuelve hasta la siguiente ocasión (otra clave).
  const [closed, setClosed] = useState<string | null>(null);
  // En el móvil empieza recogida (solo el botón); se abre al tocarlo.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [peekKey]);
  // Junto al registro: un clic la amplía un poco y otro la devuelve a miniatura.
  const [big, setBig] = useState(false);
  useEffect(() => setBig(false), [peekKey]);
  const shown = on && !!peek && closed !== peekKey;
  const free = useDrag(POS_KEY);
  const docked = useDrag(DOCK_POS_KEY);
  const hotels = !peek ? [] : peek.kind === 'stay' ? [peek.hotel] : peek.hotels;
  const area = useArea(shown, peekKey, hotels.length);
  // Estancias: la cara A (lo que cuesta cada noche); lo demás, la B (precios).
  const side = peek?.kind === 'stay' ? 'A' : 'B';
  // Solo sale cuando las imágenes ya han cargado: si no, se veía una raya (el marco sin la
  // imagen) que se iba ensanchando.
  const urls = hotels.map((h) => cardImage(h, side)).join('|');
  const [ready, setReady] = useState('');
  useEffect(() => {
    if (!urls || !shown) return;
    let alive = true, left = urls.split('|').length;
    for (const u of urls.split('|')) {
      const im = new Image();
      im.onload = im.onerror = () => { if (--left === 0 && alive) setReady(urls); };
      im.src = u;
    }
    return () => { alive = false; };
  }, [urls, shown]);
  if (!shown || !peek) return null;

  // Sin sitio sobre el registro (o en el móvil): el botón, para no tapar las fichas.
  if (!open && (phone || (area && !area.dock))) {
    // (Con el registro plegado en su franja de abajo, justo encima: si no, tapaba «Ver registro».)
    const strip = phone ? null : document.querySelector('.log-dock.folded .log-strip')?.getBoundingClientRect();
    const at = strip ? { bottom: Math.max(12, innerHeight - strip.top + 8), right: Math.max(12, innerWidth - strip.right) } : undefined;
    return (
      <button className="card-peek-chip" style={at} onClick={() => setOpen(true)}>
        <img src={logoImage(hotels[0])} alt="" /> {tr('Ver tarjeta', 'See card')}
      </button>
    );
  }
  if (!area || ready !== urls) return null;
  // Lo más grandes que quepan en el hueco (las dos, una al lado de la otra).
  const n = hotels.length;
  const h = area.dock ? area.dock.h : Math.max(120, Math.min(area.height - 2 * GAP, ((area.width - 2 * GAP - GAP * (n - 1)) / n) / CARD_RATIO, 520));
  const { off, dragging, handlers } = area.dock ? docked : free;
  // Ampliada: crece hacia arriba y hacia dentro (a la izquierda; online, a la derecha) desde su
  // esquina, hasta casi tocar el panel del turno y sin salirse de la columna de la derecha. Si la
  // has movido, hasta el borde de la ventana.
  const moved = off.x !== 0 || off.y !== 0;
  const bottom = area.top + (area.height + h) / 2 + off.y;
  const wide = !area.dock ? 0 : moved
    ? (area.dock.left ? innerWidth - GAP - (area.left + off.x) : area.left + area.width + off.x - GAP)
    : (area.dock.left ? area.dock.edge - area.left : area.left + area.width - area.dock.edge);
  const tall = moved ? bottom - GAP : bottom - (area.dock?.top ?? 0);
  const zoom = area.dock && big ? Math.max(1, Math.min(tall / h, wide / area.width)) : 1;
  return (
    <div className={`card-peek${area.dock ? ` docked${area.dock.left ? ' left' : ''}` : ''}${zoom > 1 ? ' big' : ''}${dragging ? ' dragging' : ''}`} key={peekKey} role="complementary" aria-label={tr('Tarjeta del hotel', 'Hotel card')}
      style={{ left: area.left, top: area.top, width: area.width, height: area.height, '--peek-h': `${Math.round(h)}px` } as React.CSSProperties}>
      <div className="peek-move" style={{ transform: `translate(${off.x}px, ${off.y}px)${zoom > 1 ? ` scale(${zoom})` : ''}` }} {...handlers}
        title={tr('Arrástrala si tapa algo (doble clic: a su sitio)', 'Drag it if it covers something (double-click: back to its place)')}>
      <div className="peek-cards">
        {hotels.map((hotel) => (
          <button key={hotel} className="peek-card" onClick={() => (area.dock ? setBig((b) => !b) : onOpen(hotel))}
            title={area.dock ? (big ? tr('Hacerla pequeña', 'Make it small') : tr('Ampliarla', 'Enlarge it')) : tr('Ver la tarjeta entera', 'See the whole card')}>
            <img src={cardImage(hotel, side)} alt={HOTELS[hotel].name} draggable={false} />
          </button>
        ))}
        <button className="icon-btn peek-close" onClick={() => setClosed(peekKey)} title={tr('Ocultar', 'Hide')} aria-label={tr('Ocultar', 'Hide')}>
          <Icon name="close" size={14} />
        </button>
      </div>
      </div>
    </div>
  );
}
