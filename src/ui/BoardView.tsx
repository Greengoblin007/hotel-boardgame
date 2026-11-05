import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { BOARD_PX, LAYOUT, SPACES, entranceSlot, nextSpace, type Box } from '../game/board';
import type { Piece } from './Placement';
import type { BuildPick } from './ActionPanel';
import { PLAYER_COLORS, nightlyRate, stars, type GameState } from '../game/engine';
import type { Risk } from '../game/danger';
import { HOTELS, HOTEL_IDS, type HotelId } from '../game/hotels';
import { BOARD_IMAGE, fmt, ink } from './assets';
import { hotelAt, preloadHotelMasks } from './hotelHit';
import { sfx } from './sound';
import { HOP_MS, SETTLE_MS, diceMs } from './timing';
import { isNextAction } from './useGameSounds';
import { tr } from './i18n';
import { calmWater } from './motion';

const pct = (v: number) => `${(v / BOARD_PX) * 100}%`;

interface Props {
  state: GameState;
  highlight?: number[];
  /** Hotel cuya entrada se está colocando (para resaltar sus huecos). */
  pickHotel?: HotelId;
  /** Avisa de si algún coche está en marcha (incluida la espera al dado). */
  onMovingChange?: (moving: boolean) => void;
  onSpaceClick?: (space: number) => void;
  onHotelClick?: (hotel: HotelId) => void;
  /** Antes de tirar: casillas a 1..6 del jugador y las entradas rivales entre ellas. */
  danger?: { spaces: number[]; risks: Risk[] } | null;
  /** Piezas sobre el tablero (el dado de permisos, encima del Ayuntamiento). */
  children?: React.ReactNode;
  /** Edificios recién construidos aún por colocar (Placement.tsx): en su sitio, su silueta. */
  pending?: Piece[];
  /** Pedir obra en el tablero (modo pausado): los solares libres de tus hoteles, que se tocan. */
  plan?: BuildPlanProps | null;
}

export function BoardView({ state, highlight = [], pickHotel, onSpaceClick, onHotelClick, onMovingChange, danger, children, pending = [], plan }: Props) {
  const { shown, hops } = useAnimatedPositions(state);
  // En marcha mientras algún coche no esté en su casilla; «aterriza» al acabar el último salto.
  const moving = shown.some((v, i) => v !== state.players[i]?.pos);
  useEffect(() => {
    if (moving) { onMovingChange?.(true); return; }
    const t = setTimeout(() => onMovingChange?.(false), HOP_MS * 0.85 + SETTLE_MS);
    return () => clearTimeout(t);
  }, [moving]); // eslint-disable-line react-hooks/exhaustive-deps
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HotelId | null>(null);
  // Entrada bajo el ratón: muestra lo que cuesta alojarse allí.
  const [hoverEntrance, setHoverEntrance] = useState<HotelId | null>(null);
  useEffect(() => { void preloadHotelMasks(); }, []);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (clickTimer.current) clearTimeout(clickTimer.current); }, []);

  const built = Object.fromEntries(HOTEL_IDS.map((h) => [h, state.hotels[h].built])) as Record<HotelId, number>;
  const hit = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return hotelAt(((e.clientX - r.left) / r.width) * BOARD_PX, ((e.clientY - r.top) / r.height) * BOARD_PX, built);
  };

  return (
    <div
      ref={ref}
      className={`board${hover ? ' over-hotel' : ''}`}
      onMouseMove={(e) => setHover(hit(e))}
      onMouseLeave={() => { setHover(null); setHoverEntrance(null); }}
      onClick={(e) => {
        setHoverEntrance(null);
        // Se abre un instante después: el doble toque (zoom en el móvil) no abre la ficha.
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = null;
        const h = hit(e);
        if (h && e.detail < 2) clickTimer.current = setTimeout(() => onHotelClick?.(h), 320);
      }}
    >
      <img className="board-img" src={BOARD_IMAGE} alt={tr('Tablero', 'Board')} draggable={false} />
      {/* Las aguas del río, en movimiento (destellos que corren río abajo, solo dentro del río). */}
      <div className="river-water" aria-hidden />
      {/* Oleaje en las dos playas de la derecha: destellos hacia la orilla y olas sueltas. */}
      <div className="sea-water" aria-hidden />
      <Waves beach={0} />
      <Waves beach={1} />

      {HOTEL_IDS.map((h) => <HotelPlot key={h} hotel={h} state={state} pending={pending} />)}
      {plan && <BuildPlan {...plan} state={state} />}

      <EntranceLayer state={state} onHover={setHoverEntrance} />
      <EntranceCandidates candidates={highlight} pickHotel={pickHotel} onSlotClick={onSpaceClick} />

      {danger && !moving && <DangerLayer danger={danger} state={state} />}

      {state.players.map((p) =>
        p.out ? null : <Car key={p.id} color={p.color} name={p.name} pos={shown[p.id]} hop={hops[p.id]} id={p.id} current={p.id === state.current} />,
      )}

      {children}

      {hoverEntrance ? <StayCaption hotel={hoverEntrance} state={state} /> : hover && <HoverCaption hotel={hover} state={state} />}
    </div>
  );
}

// --- Ambiente: olas ---------------------------------------------------------------------

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Olas de una playa: llegan sueltas, a ratos al azar y cada una con su fuerza y su ritmo
 *  (la espuma sube por la arena, la deja mojada y se retira). */
function Waves({ beach }: { beach: 0 | 1 }) {
  // Puede haber dos olas a la vez (una llega mientras la otra se retira).
  const [waves, setWaves] = useState<{ n: number; dur: number; peak: number }[]>([]);
  useEffect(() => {
    if (calmWater()) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let n = 0;
    const next = (wait: number) => {
      timers.push(setTimeout(() => {
        const w = { n: ++n, dur: rand(3.6, 6.2), peak: rand(0.55, 1) };
        setWaves((ws) => [...ws, w]);
        timers.push(setTimeout(() => setWaves((ws) => ws.filter((x) => x.n !== w.n)), w.dur * 1000 + 100));
        next(w.dur * 1000 * rand(0.55, 1.15));
      }, wait));
    };
    next(rand(0, 2500));
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <>
      {waves.map((w) => {
        const style = { '--dur': `${w.dur.toFixed(2)}s`, '--peak': w.peak.toFixed(2) } as CSSProperties;
        const mask = (band: string) => ({ ...style, WebkitMaskImage: `url(/sprites/board/shore_${band}_${beach}.png)`, maskImage: `url(/sprites/board/shore_${band}_${beach}.png)` });
        return (
          <div key={w.n} className="wave" aria-hidden>
            <div className="shore-foam near" style={mask('near')} />
            <div className="shore-foam wet" style={mask('far')} />
            <div className="shore-foam far" style={mask('far')} />
          </div>
        );
      })}
    </>
  );
}

function HoverCaption({ hotel, state }: { hotel: HotelId; state: GameState }) {
  const h = state.hotels[hotel];
  const owner = h.owner === null ? null : state.players[h.owner];
  const n = stars(state, hotel);
  return (
    <div className="hover-caption">
      <b>{HOTELS[hotel].name}</b>
      {owner ? <> · <span style={{ color: ink(owner.color) }}>{owner.name}</span></> : <> · {tr('en venta', 'for sale')} ({fmt(HOTELS[hotel].land)})</>}
      {n > 0 && <span className="stars"> {'★'.repeat(n)}</span>}
    </div>
  );
}

/** Alcance de la próxima tirada: el número a sacar en cada casilla y, en rojo, las entradas rivales con lo que costarían. */
function DangerLayer({ danger, state }: { danger: { spaces: number[]; risks: Risk[] }; state: GameState }) {
  // Lo que costaría cada entrada rival va debajo de su número; si ahí choca con otro número u
  // otra etiqueta (entradas seguidas, curvas del recorrido), arriba, y si choca en los dos
  // sitios, donde choque menos. Se mide ya pintado (clase «up» directa, sin repintar).
  const marks = useRef<(HTMLDivElement | null)[]>([]);
  useLayoutEffect(() => {
    const els = marks.current.filter((e): e is HTMLDivElement => !!e);
    const placed = els.map((e) => e.querySelector('.reach-n')!.getBoundingClientRect());
    const overlap = (r: DOMRect) => placed.reduce((sum, p) =>
      sum + Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left)) * Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top)), 0);
    for (const e of els) {
      const cost = e.querySelector('.reach-cost');
      if (!cost) continue;
      e.classList.remove('up');
      const down = overlap(cost.getBoundingClientRect());
      if (down > 0) {
        e.classList.add('up');
        if (overlap(cost.getBoundingClientRect()) >= down) e.classList.remove('up');
      }
      placed.push(cost.getBoundingClientRect());
    }
  }, [danger.spaces.join(), danger.risks.map((r) => r.space).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  marks.current.length = new Set(danger.spaces).size; // (sin marcas de una tirada anterior)
  return (
    <>
      {/* Si la casilla de llegada está ocupada se cae en la siguiente: varias tiradas pueden
          acabar en la misma casilla («2·3»). */}
      {[...new Set(danger.spaces)].map((sp, i) => {
        const risk = danger.risks.find((r) => r.space === sp);
        const s = SPACES[sp];
        const rolls = danger.spaces.flatMap((x, k) => (x === sp ? [k + 1] : []));
        return (
          <div key={sp} ref={(e) => { marks.current[i] = e; }} className={`reach${risk ? ' risk' : ''}`} style={{ left: pct(s.x), top: pct(s.y), animationDelay: `${i * 60}ms` }}>
            <span className={`reach-n${rolls.length > 1 ? ' multi' : ''}`}>{rolls.join('·')}</span>
            {risk && (
              <span className="reach-cost" style={{ '--pc': state.players[risk.owner].color } as CSSProperties}>
                ⚠ {fmt(risk.min)}–{fmt(risk.max)}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Al pasar por una entrada: «Royal de Beto ★★ · 300 por noche (de 300 a 1.800)». */
function StayCaption({ hotel, state }: { hotel: HotelId; state: GameState }) {
  const h = state.hotels[hotel];
  const owner = h.owner === null ? null : state.players[h.owner];
  const rate = nightlyRate(state, hotel);
  const n = stars(state, hotel);
  return (
    <div className="hover-caption">
      🚪 <b>{HOTELS[hotel].name}</b>
      {owner && <> {tr('de', 'by')} <span style={{ color: ink(owner.color) }}>{owner.name}</span></>}
      {n > 0 && <span className="stars"> {'★'.repeat(n)}</span>}
      {rate > 0
        ? <> · <b>{fmt(rate)}</b> {tr('por noche', 'per night')} ({tr('de {min} a {max}', 'from {min} to {max}', { min: fmt(rate), max: fmt(rate * 6) })})</>
        : <> · {tr('aún sin hotel: no se cobra estancia', 'no hotel yet: no stay is charged')}</>}
    </div>
  );
}

/** Avanza las fichas casilla a casilla, con un saltito y un «toc» en cada una.
 *  Tras una tirada, espera a que el dado 3D termine de rodar.
 *  Devuelve la casilla mostrada de cada coche y cuántos saltos lleva (para animarlos). */
function useAnimatedPositions(state: GameState): { shown: number[]; hops: number[] } {
  const target = state.players.map((p) => p.pos);
  const [shown, setShown] = useState(target);
  const [hops, setHops] = useState(() => target.map(() => 0));
  const key = target.join(',');
  const ref = useRef(shown);
  ref.current = shown;
  // Estado del render anterior (se actualiza en un efecto declarado después de este).
  const prevRender = useRef<GameState | null>(null);
  const landTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => landTimers.current.forEach(clearTimeout), []);
  useEffect(() => {
    const prev = prevRender.current;
    const rolled = !!prev && state.rollSeq !== prev.rollSeq && state.lastRoll?.kind === 'move';
    // Un salto de estado (cargar partida, reconectar) coloca los coches sin animación ni sonido.
    if (prev && !isNextAction(prev, state)) {
      setShown(target);
      return;
    }
    let hop = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    const step = () => {
      const cur = ref.current;
      if (cur.every((v, i) => v === target[i])) { clearInterval(timer); return; }
      const next = cur.map((v, i) => (v === target[i] ? v : nextSpace(v)));
      // El golpe del dado al caer, en el mismo instante que el primer salto (se oyen como uno).
      if (rolled && hop === 0) sfx.diceLand();
      sfx.hop(hop++);
      // Soniquete al aterrizar en la casilla final (cuando acaba ese último salto).
      if (next.some((v, i) => v === target[i] && cur[i] !== target[i])) {
        landTimers.current = [...landTimers.current.slice(-8), setTimeout(sfx.land, HOP_MS * 0.85)];
      }
      setHops((h) => h.map((n, i) => (cur[i] === target[i] ? n : n + 1)));
      setShown(next);
    };
    const start = setTimeout(() => { step(); timer = setInterval(step, HOP_MS); }, rolled ? diceMs() : 0);
    return () => { clearTimeout(start); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { prevRender.current = state; }, [state]);
  return shown.length === target.length ? { shown, hops } : { shown: target, hops: target.map(() => 0) };
}

const boxStyle = (b: Box): CSSProperties => ({ left: pct(b.x), top: pct(b.y), width: pct(b.w) });

const POP_MS = 1300;

/**
 * Desde qué índice son nuevos los elementos de una lista que crece (edificios recién
 * construidos), durante POP_MS; Infinity si no hay ninguno nuevo. Al montar (cargar una
 * partida) no hay nada nuevo. Va en un efecto de maquetación para no pintar ni un
 * fotograma el edificio antes de que empiece su animación.
 */
function useNewFrom(count: number): number {
  const prev = useRef(count);
  const [from, setFrom] = useState(Infinity);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = count;
    if (count <= before) { if (count < before) setFrom(Infinity); return; }
    setFrom(before);
    sfx.rise();
    const t = setTimeout(() => setFrom(Infinity), POP_MS);
    return () => clearTimeout(t);
  }, [count]);
  return from;
}

function HotelPlot({ hotel, state, pending }: { hotel: HotelId; state: GameState; pending: Piece[] }) {
  const lay = LAYOUT.hotels[hotel];
  const h = state.hotels[hotel];
  // Lo pendiente de colocar aún no está: en su sitio va su silueta (que brilla si le toca).
  const mine = pending.filter((p) => p.hotel === hotel);
  const shownBuilt = h.built - mine.filter((p) => p.index !== 'fac').length;
  const facPending = mine.find((p) => p.index === 'fac');
  const newFrom = useNewFrom(shownBuilt);
  const newFacilities = useNewFrom(h.facilities && !facPending ? 1 : 0) === 0;
  const slotKey = (i: number | 'fac') => mine.find((p) => p.index === i)?.key;
  const active = pending[0]?.key;
  return (
    <>
      {h.facilities && lay.facilities.img && (facPending ? (
        <PieceSlot key={facPending.key} box={lay.facilities} img={lay.facilities.img} slot={facPending.key} active={facPending.key === active} manual={facPending.manual} fac />
      ) : (
        // La zona recreativa solo aparece cuando se compra.
        <div className={`facilities${newFacilities ? ' pop' : ''}`} style={boxStyle(lay.facilities)}>
          <img src={lay.facilities.img} draggable={false} />
          {newFacilities && <Dust />}
        </div>
      ))}
      {/* Se construyen en su orden, pero se pintan de atrás adelante (por su base, `z`). */}
      {lay.buildings.slice(0, h.built).map((b, i) => ({ b, i })).sort((p, q) => (p.b.z ?? 0) - (q.b.z ?? 0)).map(({ b, i }) => {
        const key = i >= shownBuilt ? slotKey(i) : undefined;
        return key
          ? <PieceSlot key={key} box={b} img={b.img} slot={key} active={key === active} manual={!!mine.find((p) => p.key === key)?.manual} />
          : <Building key={i} hotel={hotel} box={b} index={i} pop={i >= newFrom} />;
      })}
    </>
  );
}

interface BuildPlanProps { hotels: HotelId[]; pick: BuildPick | null; onPick: (p: BuildPick) => void; /** Ya pedida: solo se ve. */ fixed?: boolean }

/**
 * La obra, elegida en el tablero: en los solares libres de tus hoteles, la silueta de cada
 * edificio por levantar. Tocar uno pide el permiso hasta él (los de antes van con él: se
 * construyen en orden); los pedidos se ven como planos azules que laten.
 */
function BuildPlan({ hotels, pick, onPick, fixed = false, state }: BuildPlanProps & { state: GameState }) {
  return (
    <>
      {hotels.flatMap((hotel) => {
        const lay = LAYOUT.hotels[hotel];
        const built = state.hotels[hotel].built;
        return lay.buildings.map((b, i) => ({ b, i })).slice(built).sort((p, q) => (p.b.z ?? 0) - (q.b.z ?? 0)).map(({ b, i }) => {
          const n = i - built + 1;
          const on = pick?.hotel === hotel && n <= pick.count;
          if (fixed && !on) return null;
          return (
            <button key={`${hotel}:${i}`} className={`plan-slot${on ? ' on' : ''}${fixed ? ' fixed' : ''}`} disabled={fixed} style={boxStyle(b)} data-ghost={`plan-${hotel}-${n}`}
              onClick={(e) => { e.stopPropagation(); sfx.bid(); onPick({ hotel, count: on && n === pick!.count && n > 1 ? n - 1 : n }); }}
              title={tr('Pedir permiso para {n} en el {who}', 'Ask a permit for {n} at the {who}', { n: n === 1 ? tr('1 edificio', '1 building') : tr('{n} edificios', '{n} buildings', { n }), who: HOTELS[hotel].name })}
              aria-pressed={on}>
              {b.img ? <img src={b.img} draggable={false} alt="" /> : <div className="placeholder slot-ph" />}
              {on && <span className="plan-n">{n}</span>}
            </button>
          );
        });
      })}
    </>
  );
}

/** El sitio de una pieza por colocar: su silueta, que brilla y late cuando es su turno. */
function PieceSlot({ box, img, slot, active, manual, fac = false }: { box: Box; img?: string; slot: string; active: boolean; manual: boolean; fac?: boolean }) {
  return (
    <div className={`piece-slot${active ? ' active' : ''}${manual ? ' manual' : ''}${fac ? ' fac' : ''}`} data-slot={slot} style={boxStyle(box)}>
      {/* (Sin dibujo todavía: el mismo bloque provisional que el edificio.) */}
      {img ? <img src={img} draggable={false} alt="" /> : <div className="placeholder slot-ph" />}
    </div>
  );
}

/** Polvareda de obra a los pies de un edificio recién levantado. */
function Dust() {
  return (
    <span className="dust" aria-hidden>
      {[-1, -0.6, -0.25, 0.25, 0.6, 1].map((k, i) => (
        <i key={i} style={{ '--x': `${50 + k * 42}%`, '--dx': `${k * 2.2}cqw`, '--d': `${0.28 + Math.abs(k) * 0.08}s` } as CSSProperties} />
      ))}
    </span>
  );
}

export function Building({ hotel, box, index, pop = false }: { hotel: HotelId; box: Box; index: number; pop?: boolean }) {
  // Sin contorno, brillo ni sombra. Al construirlo, brota del suelo con un rebote y
  // levanta polvo.
  return (
    <div className={`building${pop ? ' pop' : ''}`} style={boxStyle(box)}>
      {box.img ? (
        <img src={box.img} draggable={false} />
      ) : (
        // Relleno provisional hasta que exista el dibujo del edificio.
        <div className="placeholder" style={{ background: HOTELS[hotel].color }}>
          <span>{index === 0 ? HOTELS[hotel].name : index + 1}</span>
        </div>
      )}
      {pop && <Dust />}
    </div>
  );
}

/**
 * Entradas amarillas (como las piezas originales) dibujadas exactamente sobre el
 * rectángulo negro de la casilla que da al hotel. Van por debajo de los edificios,
 * que nunca deben quedar tapados.
 */
function EntranceLayer({ state, onHover }: { state: GameState; onHover: (h: HotelId | null) => void }) {
  const points = (poly: [number, number][]) => poly.map(([x, y]) => `${x},${y}`).join(' ');
  return (
    <svg className="entrance-layer" viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`}>
      <defs>
        <linearGradient id="entrance-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe56e" />
          <stop offset="0.55" stopColor="#f3c417" />
          <stop offset="1" stopColor="#d6a40b" />
        </linearGradient>
      </defs>
      {SPACES.map((s) => {
        const hotel = state.entrances[s.index];
        const slot = hotel && entranceSlot(s.index, hotel);
        if (!hotel || !slot) return null;
        return (
          <polygon
            key={s.index}
            className="entrance"
            points={points(slot.poly)}
            onMouseEnter={() => onHover(hotel)}
            onMouseLeave={() => onHover(null)}
            // En el táctil no hay «pasar por encima»: un toque enseña el precio (y otro fuera lo quita).
            onClick={(e) => { e.stopPropagation(); onHover(hotel); }}
          />
        );
      })}
    </svg>
  );
}

/** Huecos candidatos al colocar una entrada: en su propia capa, por encima de todo. */
/** Lo que hay de un punto a un polígono (0 si está dentro), en px del tablero. */
function distToPoly(x: number, y: number, poly: [number, number][]): number {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi, dy = yj - yi;
    const t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - (xi + t * dx), y - (yi + t * dy)));
  }
  return inside ? 0 : best;
}

/** Hasta dónde vale un toque fuera del hueco (la mitad del trazo de .entrance-hit). */
const HIT_REACH = 55;

function EntranceCandidates({ candidates, pickHotel, onSlotClick }: {
  candidates: number[]; pickHotel?: HotelId; onSlotClick?: (space: number) => void;
}) {
  if (!pickHotel || candidates.length === 0) return null;
  const points = (poly: [number, number][]) => poly.map(([x, y]) => `${x},${y}`).join(' ');
  const slots = candidates.flatMap((i) => { const slot = entranceSlot(i, pickHotel); return slot ? [{ i, slot }] : []; });
  // Un solo clic para todos: gana el hueco donde cae o, si cae fuera, el más cercano (las
  // zonas de toque ampliadas se solapan entre vecinos y antes ganaba la pintada encima,
  // que era la del hueco de al lado).
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    // Justo sobre un hueco: ese.
    const on = (e.target as Element).closest?.('[data-ghost^="slot-"]')?.getAttribute('data-ghost');
    if (on) { e.stopPropagation(); onSlotClick?.(Number(on.slice(5))); return; }
    const m = e.currentTarget.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let best: { i: number; d: number } | null = null;
    for (const { i, slot } of slots) {
      const d = distToPoly(p.x, p.y, slot.poly);
      if (!best || d < best.d) best = { i, d };
    }
    if (best && best.d <= HIT_REACH) { e.stopPropagation(); onSlotClick?.(best.i); }
  };
  return (
    <svg className="entrance-candidates" viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`} onClick={click}>
      {/* Zonas de toque más grandes que el hueco (con el dedo, el hueco solo era muy pequeño). */}
      {slots.map(({ i, slot }) => <polygon key={`h${i}`} className="entrance-hit" points={points(slot.poly)} />)}
      {slots.map(({ i, slot }) => (
        <polygon key={`c${i}`} className="entrance-candidate" data-ghost={`slot-${i}`} points={points(slot.poly)}>
          <title>{tr('Poner aquí la entrada del {hotel}', 'Place the {hotel} entrance here', { hotel: HOTELS[pickHotel].name })}</title>
        </polygon>
      ))}
    </svg>
  );
}

/** Plazas del aparcamiento de salida en el dibujo del tablero (px de 1254): rosa, azul, gris y naranja, como los colores de los jugadores. */
const PARKING = [{ x: 28, y: 615 }, { x: 29, y: 660 }, { x: 30, y: 703 }, { x: 30, y: 747 }];

/** Mezcla un color #rrggbb con blanco (k > 0) o con negro (k < 0). */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(k > 0 ? c + (255 - c) * k : c * (1 + k)));
  return `rgb(${ch.join(',')})`;
}

/**
 * Coche de cada jugador, como las piezas del juego original: un cochecito de plástico de un
 * solo color, todo redondeado (capó, cabina abombada y cola), con las ruedas apenas marcadas
 * en el mismo plástico y el brillo suave de arriba. Sin ventanillas, cromados ni faros.
 */
function CarArt({ color, id }: { color: string; id: number }) {
  const g = `car-${id}`;
  const edge = shade(color, -0.45);
  return (
    <svg viewBox="0 0 48 26" width="100%" aria-hidden>
      <defs>
        <linearGradient id={`${g}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={shade(color, 0.3)} />
          <stop offset="0.55" stopColor={color} />
          <stop offset="1" stopColor={shade(color, -0.25)} />
        </linearGradient>
      </defs>
      {/* Ruedas: bultos del mismo plástico, algo más oscuros, asomando por debajo. */}
      {[13, 35].map((cx) => <ellipse key={cx} cx={cx} cy="19.4" rx="4.2" ry="3.6" fill={shade(color, -0.35)} stroke={edge} strokeWidth="0.8" />)}
      {/* Carrocería de una pieza: cabina abombada en medio, capó y cola redondeados. */}
      <path d="M4 18.4 Q2.6 13.4 7.4 12.4 L14.2 11.6 Q17.4 5.6 24.4 5.6 Q31.2 5.6 34.4 11.4 L41 12.2 Q45.6 12.9 45.2 17 Q45 18.6 43 18.8 L5.8 18.8 Q4.4 18.8 4 18.4 Z"
        fill={`url(#${g}-body)`} stroke={edge} strokeWidth="0.9" strokeLinejoin="round" />
      {/* El brillo del plástico: sobre la cabina y a lo largo del capó. */}
      <path d="M18.6 9.4 Q21.6 7.2 25.4 7.3" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M7.6 14 Q11 13.2 14.6 13" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

function Car({ color, name, pos, hop, id, current }: { color: string; name: string; pos: number; hop: number; id: number; current: boolean }) {
  const s = SPACES[pos];
  // En el aparcamiento cada coche está en su plaza (la de su color), dentro de sus líneas:
  // más pequeño y girado como ella. Al salir recupera su tamaño.
  const parked = pos === 0;
  const spot = PARKING[Math.max(0, PLAYER_COLORS.indexOf(color)) % PARKING.length] ?? PARKING[id % PARKING.length];
  const x = parked ? spot.x : s.x;
  const y = parked ? spot.y : s.y;
  return (
    <div className={`car${current ? ' current' : ''}${parked ? ' parked' : ''}`} data-player={id} style={{ left: pct(x), top: pct(y), transitionDuration: `${HOP_MS}ms` }} title={name}>
      {/* La clave cambia en cada casilla: reinicia la animación del salto. */}
      <div key={hop} className={`car-jump${hop ? ' jumping' : ''}`} style={{ animationDuration: `${HOP_MS}ms` }}>
        <div className="car-body">
          <CarArt color={color} id={id} />
        </div>
      </div>
      <div key={`s${hop}`} className={`car-shadow${hop ? ' jumping' : ''}`} style={{ animationDuration: `${HOP_MS}ms` }} />
    </div>
  );
}
