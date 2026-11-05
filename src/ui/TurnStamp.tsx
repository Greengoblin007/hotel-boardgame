import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isComplete, type GameState } from '../game/engine';
import type { HotelId } from '../game/hotels';
import { ink } from './assets';
import { sfx } from './sound';
import { tr } from './i18n';
import { overlayRoot } from './overlays';

/** Si no tiras, el aviso vuelve cada tanto (por si no te habías enterado). */
const REPEAT_MS = 10_000;
/** Lo que dura el rótulo en pantalla (golpe, pausa y difuminado). */
const STAMP_MS = 1900;

/**
 * «¡ES TU TURNO!»: letras enormes de tu color que se estampan contra la pantalla con un
 * «whoosh» y se desvanecen. Salta cuando te toca tirar (no al repetir por sacar un 6) y
 * se repite cada pocos segundos mientras no tires.
 * `turnKey` identifica el turno (cambia cuando pasa a otro jugador o de fase).
 */
/** Renglones del rótulo: el nombre va en grande y lo demás más pequeño (`small`). */
export type StampLine = { t: string; small?: boolean };

export function TurnStamp({ active, turnKey, text, color }: { active: boolean; turnKey: string; text: StampLine[]; color: string }) {
  const [seq, setSeq] = useState(0);
  const fired = useRef('');
  useEffect(() => {
    if (!active) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      if (document.hidden) return;
      // Si se está anunciando otra cosa (una ruina, un evento), espera a que acabe: no se pisan.
      if (performance.now() < busyUntil) { clearTimeout(retry); retry = setTimeout(fire, busyUntil - performance.now() + 100); return; }
      // (También con una ventana abierta, reglas o ficha de hotel: se estampa encima, para
      // que quien se ha quedado mirándola sepa que le toca tirar.)
      fired.current = turnKey;
      setSeq((n) => n + 1);
      sfx.yourTurn();
      shake(260);
    };
    if (fired.current !== turnKey) fire();
    const t = setInterval(fire, REPEAT_MS);
    return () => { clearInterval(t); clearTimeout(retry); };
  }, [active, turnKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se quita al acabar la animación, o en cuanto tiras.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seq) return;
    setShown(seq);
    const t = setTimeout(() => setShown(0), STAMP_MS);
    return () => clearTimeout(t);
  }, [seq]);
  const pose = useMemo(() => stampPose(), [shown]);
  if (!shown || !active) return null;
  return onScreen(
    <div key={shown} className="turn-stamp" aria-live="assertive" style={{ '--pc': color, '--pc-ink': ink(color) ?? color, ...pose } as React.CSSProperties}>
      <StampText lines={text} />
    </div>
  );
}

/** Lo que dura «¡ARRUINADO!» (golpe, se viene abajo y se difumina). */
const RUIN_MS = 2600;
/** Hasta cuándo hay otro rótulo en pantalla (ruina o evento): mientras, «¡ES TU TURNO!» espera. */
let busyUntil = 0;
/** Cuánto le queda al rótulo que se está viendo (ruina o evento); 0 si ninguno. */
export const stampBusyMs = () => Math.max(0, busyUntil - performance.now());
/** Lo que dura «¡ARRUINADO!» y un respiro: la fanfarria de victoria suena después. */
export const RUIN_GAP_MS = RUIN_MS + 300;

/**
 * «¡ARRUINADO!»: cuando un jugador se queda fuera, se estampa igual que «¡ES TU TURNO!»
 * (con su color) y luego se viene abajo. A ti te sale «¡ARRUINADO!»; de los demás, con su nombre.
 * Salta con lo que se ve (tras el dado y el coche), no al recargar la página.
 */
export function RuinStamp({ players, isYou }: { players: { id: number; name: string; color: string; out: boolean }[]; isYou: (id: number) => boolean }) {
  const outKey = players.map((p) => (p.out ? 1 : 0)).join('');
  const prev = useRef(outKey);
  const [ruin, setRuin] = useState<{ seq: number; text: StampLine[]; color: string; pose: Pose } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = outKey;
    // Si caen varios a la vez, se anuncia el primero (de quien mira, si es él).
    const fresh = players.filter((p, i) => p.out && before[i] === '0');
    if (!fresh.length) return;
    const p = fresh.find((q) => isYou(q.id)) ?? fresh[0];
    const text: StampLine[] = isYou(p.id) ? [{ t: tr('¡BANCARROTA!', 'BANKRUPT!') }]
      : [{ t: tr('¡{who}', '{who}', { who: p.name.toUpperCase() }) }, { t: tr('SE ARRUINA!', 'IS BANKRUPT!'), small: true }];
    busyUntil = performance.now() + RUIN_MS;
    setRuin((r) => ({ seq: (r?.seq ?? 0) + 1, text, color: p.color, pose: stampPose(5) }));
    sfx.ruined();
    shake(300);
  }, [outKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ruin) return;
    const t = setTimeout(() => setRuin(null), RUIN_MS);
    return () => clearTimeout(t);
  }, [ruin]);
  if (!ruin) return null;
  return onScreen(
    <div key={ruin.seq} className="turn-stamp ruin" aria-live="assertive" style={{ '--pc': ruin.color, ...ruin.pose } as React.CSSProperties}>
      <StampText lines={ruin.text} />
    </div>
  );
}

/** Lo que dura el rótulo de alguien que se va o vuelve. */
const SEAT_MS = 4500;

/**
 * Online: cuando otra persona se desconecta (la IA juega por ella hasta que vuelva), cuando
 * vuelve, o cuando abandona (una IA se queda su asiento), se estampa en el centro con su color,
 * unos segundos (no hay que cerrar nada). `away`: quiénes están desconectados.
 */
export function SeatStamp({ players, away, idle = [], isYou }: { players: { id: number; name: string; color: string; bot?: boolean; out: boolean }[]; away: number[]; idle?: number[]; isYou: (id: number) => boolean }) {
  const prev = useRef<{ away: number[]; bots: boolean[] } | null>(null);
  const [stamp, setStamp] = useState<{ seq: number; text: StampLine[]; color: string; good: boolean; pose: Pose } | null>(null);
  const bots = players.map((p) => !!p.bot);
  const key = `${away.join(',')}|${bots.map(Number).join('')}`;
  useEffect(() => {
    const before = prev.current;
    prev.current = { away, bots };
    if (!before) return; // al entrar en la partida no se anuncia nada
    let ev: { text: StampLine[]; color: string; good: boolean } | null = null;
    for (const p of players) {
      if (isYou(p.id) || p.out) continue;
      const name = p.name.toUpperCase();
      if (bots[p.id] && !before.bots[p.id]) {
        ev = { text: [{ t: tr('🏳️ ¡{who} ABANDONA!', '🏳️ {who} LEAVES!', { who: name }) }, { t: tr('Una IA ocupa su asiento', 'An AI takes their seat'), small: true }], color: p.color, good: false };
      } else if (away.includes(p.id) && !before.away.includes(p.id) && idle.includes(p.id)) {
        ev = { text: [{ t: tr('⏱️ ¡{who} NO RESPONDE!', "⏱️ {who} ISN'T RESPONDING!", { who: name }) }, { t: tr('La IA juega en su lugar hasta que vuelva', 'The AI plays for them until they come back'), small: true }], color: p.color, good: false };
      } else if (away.includes(p.id) && !before.away.includes(p.id)) {
        ev = { text: [{ t: tr('🔌 ¡{who} SE HA DESCONECTADO!', '🔌 {who} DISCONNECTED!', { who: name }) }, { t: tr('La IA juega en su lugar hasta que vuelva', 'The AI plays for them until they come back'), small: true }], color: p.color, good: false };
      } else if (!away.includes(p.id) && before.away.includes(p.id) && !bots[p.id]) {
        ev = { text: [{ t: tr('¡{who} HA VUELTO!', '{who} IS BACK!', { who: name }) }], color: p.color, good: true };
      }
    }
    if (!ev) return;
    const e = ev;
    const show = () => {
      busyUntil = performance.now() + SEAT_MS;
      setStamp((x) => ({ ...e, seq: (x?.seq ?? 0) + 1, pose: stampPose(4) }));
      if (e.good) sfx.stampGood(); else sfx.stampBad();
    };
    // Si se está viendo otro rótulo, espera a que acabe.
    const wait = busyUntil - performance.now();
    if (wait > 0) { const t = setTimeout(show, wait + 100); return () => clearTimeout(t); }
    show();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), SEAT_MS);
    return () => clearTimeout(t);
  }, [stamp]);
  if (!stamp) return null;
  return onScreen(
    <div key={stamp.seq} className="turn-stamp seat" aria-live="assertive" style={{ '--pc': stamp.color, '--pc-ink': ink(stamp.color) ?? stamp.color, ...stamp.pose } as React.CSSProperties}>
      <StampText lines={stamp.text} />
    </div>
  );
}

/**
 * Los rótulos van directamente en <body>, fuera de `.game`: la sacudida le pone un
 * `transform` a `.game`, y eso haría que un `position: fixed` de dentro se colocara
 * respecto a ella y no a la pantalla (con la página desplazada, en el móvil, el rótulo
 * saltaba de sitio y parecía salir dos veces).
 */
const onScreen = (el: React.ReactElement) => createPortal(el, overlayRoot());

/** Inclinación y posición de un rótulo (variables del CSS: --t, --dx, --dy). */
type Pose = Record<'--t' | '--dx' | '--dy', string>;

/**
 * Cada rótulo, distinto: inclinado a un lado o al otro (entre 2° y `maxTilt`) y un poco
 * descentrado, sin salirse de la pantalla (StampText ya deja margen a los lados).
 */
function stampPose(maxTilt = 7): Pose {
  const side = Math.random() < 0.5 ? -1 : 1;
  const tilt = side * (2 + Math.random() * (maxTilt - 2));
  const off = (a: number) => ((Math.random() * 2 - 1) * a).toFixed(2);
  return { '--t': `${tilt.toFixed(1)}deg`, '--dx': `${off(3)}vw`, '--dy': `${off(5)}vh` };
}

/** La pantalla entera da una sacudida al estamparse las letras. */
function shake(delay: number) {
  if (delay < 0) return;
  setTimeout(() => {
    const g = document.querySelector('.game');
    if (!g) return;
    g.classList.remove('stamp-shake');
    void (g as HTMLElement).offsetWidth;
    g.classList.add('stamp-shake');
    setTimeout(() => g.classList.remove('stamp-shake'), 400);
  }, delay);
}

/**
 * Las letras del rótulo, un renglón debajo de otro. Cada renglón se encoge lo justo para
 * caber a lo ancho (un nombre puede tener 12 letras): se mide antes de pintar.
 */
function StampText({ lines }: { lines: StampLine[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // (Con margen: al estamparse y al desvanecerse crece y se inclina un poco.)
    const max = Math.min(innerWidth * 0.78, 1100);
    for (const el of Array.from(ref.current?.children ?? []) as HTMLElement[]) {
      el.style.fontSize = '';
      const w = el.offsetWidth;
      if (w > max) el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * (max / w)}px`;
    }
  }, [lines.map((l) => l.t).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className="turn-stamp-text">
      {lines.map((l, i) => <span key={i} className={l.small ? 'stamp-small' : undefined}>{withInverted(l.t)}</span>)}
    </span>
  );
}

/**
 * «¡» y «¿» un poco más bajos, colgando por debajo de la línea (como en la buena tipografía
 * española): en la letra de los rótulos van a la altura de las mayúsculas y el «¡» parecía una «i».
 */
function withInverted(t: string): React.ReactNode {
  const parts = t.split(/([¡¿])/);
  return parts.length === 1 ? t : parts.map((p, i) => (p === '¡' || p === '¿' ? <span key={i} className="inv-mark">{p}</span> : p));
}

/** Lo que dura un rótulo de evento («¡OH NO!», «¡GRATIS!»…): más corto que los otros. */
const EVENT_MS = 1500;

type StampEvent = { text: string; good: boolean; rank: number };

/**
 * Momentos gordos de la partida (el comienzo, y lo que te afecta a ti), estampados en el centro: buenos en
 * dorado, malos en rojo. Salen con lo que se ve (cuando cae el dado y llega el coche).
 * Si coinciden varios, solo el más importante.
 */
export function EventStamp({ view, settling, isYou }: { view: GameState; settling: boolean; isYou: (id: number) => boolean }) {
  const last = useRef<GameState | null>(null);
  const [ev, setEv] = useState<(StampEvent & { seq: number; pose: Pose }) | null>(null);
  useEffect(() => {
    if (settling) return;
    const prev = last.current;
    last.current = view;
    if (!prev || view.fxSeq === prev.fxSeq) return;
    const e = stampEvents(prev, view, isYou).sort((a, b) => b.rank - a.rank)[0];
    if (!e) return;
    const show = () => {
      busyUntil = performance.now() + EVENT_MS;
      setEv((x) => ({ ...e, seq: (x?.seq ?? 0) + 1, pose: stampPose() }));
      if (e.good) sfx.stampGood(); else sfx.stampBad();
      shake(e.good ? -1 : 230);
    };
    // Si se está viendo otro rótulo (una ruina), espera a que acabe.
    const wait = busyUntil - performance.now();
    if (wait > 0) { const t = setTimeout(show, wait + 100); return () => clearTimeout(t); }
    show();
  }, [view, settling]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ev) return;
    const t = setTimeout(() => setEv(null), EVENT_MS);
    return () => clearTimeout(t);
  }, [ev]);
  if (!ev) return null;
  return onScreen(
    <div key={ev.seq} className={`turn-stamp event ${ev.good ? 'good' : 'bad'}`} aria-live="assertive" style={ev.pose as React.CSSProperties}>
      <StampText lines={[{ t: ev.text }]} />
    </div>
  );
}

/** Qué ha pasado de `prev` a `next` que merezca rótulo (para quien mira). */
function stampEvents(prev: GameState, next: GameState, isYou: (id: number) => boolean): StampEvent[] {
  const out: StampEvent[] = [];
  const p = next.phase;
  // Acaba la tirada inicial: empieza la partida (para todos).
  if (prev.phase.t === 'order' && p.t !== 'order') out.push({ text: tr('¡QUE EMPIECE EL JUEGO!', 'LET THE GAME BEGIN!'), good: true, rank: 5 });
  // Caes en una entrada rival / un rival cae en la tuya.
  if (p.t === 'stay' && prev.phase.t !== 'stay') {
    if (isYou(next.current)) out.push({ text: tr('¡OH NO!', 'OH NO!'), good: false, rank: 1 });
    else if (isYou(p.owner)) out.push({ text: tr('¡A COBRAR!', 'PAYDAY!'), good: true, rank: 1 });
  }
  // Dado de permisos.
  const r = next.lastRoll;
  if (r && r.kind === 'build' && next.rollSeq !== prev.rollSeq && isYou(r.by)) {
    if (r.face === 'green') out.push({ text: tr('¡CONCEDIDO!', 'GRANTED!'), good: true, rank: 2 });
    if (r.face === 'red') out.push({ text: tr('¡DENEGADO!', 'DENIED!'), good: false, rank: 2 });
    if (r.face === 'H') out.push({ text: tr('¡GRATIS!', 'FREE!'), good: true, rank: 2 });
    if (r.face === 'double') out.push({ text: tr('¡EL DOBLE!', 'DOUBLE!'), good: false, rank: 2 });
  }
  // Terminas un hotel (todos sus edificios).
  for (const h of Object.keys(next.hotels) as HotelId[]) {
    const owner = next.hotels[h].owner;
    if (owner !== null && isYou(owner) && isComplete(next, h) && !isComplete(prev, h)) {
      out.push({ text: tr('¡HOTEL COMPLETO!', 'HOTEL COMPLETE!'), good: true, rank: 4 });
    }
  }
  // Ganas una subasta.
  const a = prev.phase;
  if (a.t === 'auction' && p.t !== 'auction') {
    const owner = next.hotels[a.hotel].owner;
    if (owner !== null && owner !== a.seller && isYou(owner)) out.push({ text: tr('¡ADJUDICADO!', 'SOLD TO YOU!'), good: true, rank: 3 });
  }
  return out;
}
