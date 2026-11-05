import { useEffect, useRef, useState } from 'react';
import { freeEntranceSpaces, type GameState } from '../game/engine';
import { ghostPlan, GHOST_TAIL_MS, isPayStep, type GhostStep } from '../game/ghostPlan';
import { payCost, setGhostPay } from './PayTray';
import { makePieceEl, nearAngle, pieceHome, pieceSize, slotsOnScreen } from './EntranceDrag';
import type { HotelId } from '../game/hotels';
import { ink } from './assets';
import { reducedMotion } from './motion';
import { speedK } from './timing';
import { overlayRoot } from './overlays';

/**
 * Puntero fantasma: cuando juega un rival (otra persona online o la IA), su jugada no se
 * aplica de golpe. Un puntero con su color y su nombre va hasta los botones de su panel
 * (que se ven tal cual los ve él) y los pulsa; solo entonces llega la jugada.
 *
 * `useGhostReplay` devuelve el estado que hay que pintar: retiene las jugadas rivales
 * hasta que el puntero las ha hecho, de una en una y esperando a que se asiente la
 * anterior (dado y coche). Si se acumulan (pestaña en segundo plano, reconexión…), se
 * aplican sin puntero para no quedarse atrás.
 */
export function useGhostReplay(state: GameState, remote: (by: number) => boolean) {
  const [st, setSt] = useState({ seen: state, shown: state, queue: [] as GameState[] });
  let cur = st;
  if (st.seen !== state) {
    const tail = st.queue.length ? st.queue[st.queue.length - 1] : st.shown;
    if (state.fxSeq === tail.fxSeq) {
      // Mismo estado con otro aspecto (p. ej. nombres de la IA en otro idioma): se sustituye.
      cur = st.queue.length ? { seen: state, shown: st.shown, queue: [...st.queue.slice(0, -1), state] } : { seen: state, shown: state, queue: [] };
    } else if (!st.queue.length && !wantsGhost(st.shown, state, remote)) {
      cur = { seen: state, shown: state, queue: [] };
    } else {
      cur = { seen: state, shown: st.shown, queue: [...st.queue, state] };
    }
    setSt(cur);
  }
  return { shown: cur.shown, cur, setSt, remote };
}

type Replay = ReturnType<typeof useGhostReplay>;

/** Hace las jugadas retenidas, cuando lo que se ve ya se ha asentado (va tras useSettledView). */
export function useGhostRunner({ cur, setSt, remote }: Replay, settling: boolean) {
  const busy = useRef(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (busy.current || settling || !cur.queue.length) return;
    // Su puntero aún está llevando un edificio a su sitio: la jugada siguiente, después.
    if (carrying) { const t = setTimeout(() => setTick((n) => n + 1), 250); return () => clearTimeout(t); }
    // Atrasado: todo menos la última se aplica de golpe.
    if (cur.queue.length > 2) {
      setSt((s) => ({ ...s, shown: s.queue[s.queue.length - 2], queue: s.queue.slice(-1) }));
      return;
    }
    const next = cur.queue[0];
    const release = () => {
      busy.current = false;
      setSt((s) => (s.queue[0] === next ? { ...s, shown: next, queue: s.queue.slice(1) } : s));
      setTick((n) => n + 1);
    };
    if (!wantsGhost(cur.shown, next, remote)) { release(); return; }
    busy.current = true;
    const by = next.last!.by;
    const pl = cur.shown.players[by];
    const action = next.last!.action;
    const endsTurn = action.type === 'endTurn' || action.type === 'pass';
    const plan = ghostPlan(cur.shown, action);
    const prev = cur.shown;
    // Pago a mano: antes de entregar los billetes se abre su bandeja (de solo mirar), con su
    // cartera y vacía; el puntero los va dando y pulsa PAGAR. Luego se cierra.
    const withPay = async (steps: GhostStep[], last: boolean) => {
      const cut = steps.findIndex(isPayStep);
      const cost = cut >= 0 ? payCost(prev, by, action) : null;
      if (cut < 0 || !cost) { await playGhost(steps, by, pl.color, pl.name, last); return; }
      if (cut > 0) await playGhost(steps.slice(0, cut), by, pl.color, pl.name, false);
      setGhostPay({ key: `ghost-${next.fxSeq}`, amount: cost.amount, to: cost.to, wallet: prev.players[by].notes, pay: () => {}, spectate: true, change: action.type === 'giveChange', kind: cost.kind, by: pl.name, players: prev.players, color: pl.color });
      await sleep(450); // (que se vea abrirse antes de que llegue el puntero)
      await playGhost(steps.slice(cut), by, pl.color, pl.name, last);
      setGhostPay(null);
    };
    void (async () => {
      // Entrada: en vez de tocar el hueco, coge la pieza y la lleva hasta él.
      const slot = action.type === 'placeEntrance' ? plan.findIndex((st) => st.target === `[data-ghost="slot-${action.space}"]`) : -1;
      if (slot >= 0 && action.type === 'placeEntrance') {
        if (slot > 0) await playGhost(plan.slice(0, slot), by, pl.color, pl.name, false);
        await carryEntrance(by, pl.color, pl.name, action.hotel, action.space, freeEntranceSpaces(prev, action.hotel));
        const rest = plan.slice(slot + 1);
        if (rest.length) await withPay(rest, endsTurn);
      } else {
        await withPay(plan, endsTurn);
      }
      release();
    })();
  }, [cur.queue, cur.shown, settling, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

function wantsGhost(prev: GameState, next: GameState, remote: (by: number) => boolean) {
  if (!next.last || next.fxSeq !== prev.fxSeq + 1 || !remote(next.last.by)) return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  if (reducedMotion()) return false;
  return ghostPlan(prev, next.last.action).length > 0;
}

// --- El puntero --------------------------------------------------------------

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * speedK()));
let layer: HTMLDivElement | null = null;
let cursor: { x: number; y: number; by: number } | null = null;
let fade: ReturnType<typeof setTimeout> | undefined;
const lastPos = new Map<number, { x: number; y: number }>();

/** Capa del puntero (una por pantalla de partida). */
export function GhostLayer() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    layer = ref.current;
    return () => { if (layer === ref.current) layer = null; cursor = null; lastPos.clear(); };
  }, []);
  return (
    <div ref={ref} className="ghost-cursor" aria-hidden>
      <svg viewBox="0 0 24 24" width="26" height="26" overflow="visible">
        <path className="ghost-arrow" d={ARROW} fill="var(--gc)" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
        {/* Sobre lo que va a pulsar, manita (con la punta del dedo donde la de la flecha). */}
        <path className="ghost-hand" d={HAND} transform="translate(-7.6 1)" fill="var(--gc)" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
      <span className="ghost-name" />
    </div>
  );
}

function centre(el: Element, jitter = 0.22) {
  const r = el.getBoundingClientRect();
  return {
    x: r.left + r.width * (0.5 + (Math.random() - 0.5) * jitter),
    y: r.top + r.height * (0.5 + (Math.random() - 0.5) * jitter),
  };
}

function place(x: number, y: number) {
  if (!layer) return;
  layer.style.transform = `translate(${x}px, ${y}px)`;
  if (cursor) { cursor.x = x; cursor.y = y; }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Lleva el puntero hasta `to` como una mano: en curva (no en línea recta), arrancando y
 * frenando suave, más rato cuanto más lejos, pasándose un poco del sitio y corrigiendo.
 */
async function glide(to: { x: number; y: number }, run = runId, quick = false) {
  if (!cursor) return;
  const from = { x: cursor.x, y: cursor.y };
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 3) return;
  // Ley de Fitts a ojo: lo cercano es rápido, lo lejano tarda casi un segundo y medio.
  // (Un clic corto, de billete en billete: mucho más rápido.)
  const ms = (quick ? Math.min(420, Math.max(200, 150 + dist * 0.6)) : Math.min(1400, Math.max(520, 380 + dist * 1.15))) * rand(0.9, 1.15) * speedK();
  // Curva: el punto de control se aparta de la recta hacia un lado al azar.
  const bend = rand(0.08, 0.22) * (Math.random() < 0.5 ? -1 : 1);
  const c = { x: from.x + dx * 0.5 - dy * bend, y: from.y + dy * 0.5 + dx * bend };
  // Se pasa unos píxeles del objetivo (en la dirección del movimiento) y luego corrige.
  const over = dist > 80 && !quick ? Math.min(14, dist * 0.04) : 0;
  const end = { x: to.x + (dx / dist) * over, y: to.y + (dy / dist) * over };
  const t0 = await frame();
  for (let now = t0; now - t0 < ms; now = await frame()) {
    if (run !== runId) return; // otra jugada se ha quedado el puntero
    const t = easeInOut((now - t0) / ms);
    const u = 1 - t;
    place(u * u * from.x + 2 * u * t * c.x + t * t * end.x, u * u * from.y + 2 * u * t * c.y + t * t * end.y);
  }
  place(end.x, end.y);
  if (over) {
    const t1 = await frame();
    const back = rand(140, 220);
    for (let now = t1; now - t1 < back; now = await frame()) {
      const t = easeInOut((now - t1) / back);
      place(end.x + (to.x - end.x) * t, end.y + (to.y - end.y) * t);
    }
  }
  place(to.x, to.y);
}

/** Cada jugada del puntero tiene su número: si empieza otra, la anterior deja de moverlo. */
let runId = 0;

/**
 * El rival hace su jugada con el puntero. Termina siempre (aunque falte algún botón).
 * Con `retire` (la jugada acaba su turno), después se aparta hasta su ficha y se desvanece:
 * así no se queda en el panel del turno entre los punteros de los demás.
 */
async function playGhost(steps: GhostStep[], by: number, color: string, name: string, retire = false) {
  const el = layer;
  if (!el || !steps.length) return;
  clearTimeout(fade);
  const run = ++runId;
  el.style.setProperty('--gc', color);
  el.style.setProperty('--gc-ink', ink(color) ?? color);
  el.querySelector('.ghost-name')!.textContent = name;
  // Sale de donde lo dejó ese jugador, o de su ficha.
  if (!cursor || cursor.by !== by || !el.classList.contains('on')) {
    const card = document.querySelector(`.player-card[data-player="${by}"]`);
    const from = lastPos.get(by) ?? (card ? centre(card, 0) : { x: innerWidth / 2, y: innerHeight / 2 });
    cursor = { ...from, by };
    place(from.x, from.y);
    void el.offsetWidth;
    el.classList.add('on');
    await sleep(rand(250, 450));
  }
  for (const step of steps) {
    const target = document.querySelector(step.target);
    const r = target?.getBoundingClientRect();
    if (!target || !r || r.width === 0) {
      if (import.meta.env.DEV) console.warn('[ghost] no está', step.target);
      await sleep(150);
      continue;
    }
    const to = centre(target);
    el.classList.remove('hand');
    await glide(to, run, step.quick);
    el.classList.add('hand');
    // Un instante sobre el botón antes de pulsar, como quien se asegura (en los clics
    // cortos, apenas: va soltando billetes de corrido).
    await sleep(step.quick ? rand(40, 90) : rand(180, 380));
    await press(target, to, step.quick);
    if (step.type !== undefined && target instanceof HTMLInputElement) await typeInto(target, step.type);
    await sleep(step.quick ? rand(40, 80) : rand(150, 300));
  }
  el.classList.remove('hand');
  lastPos.set(by, { x: cursor!.x, y: cursor!.y });
  await sleep(GHOST_TAIL_MS);
  if (!retire) {
    fade = setTimeout(() => el.classList.remove('on'), 1600);
    return;
  }
  // Se aparta a su ficha sin hacer esperar a la jugada (que ya puede verse).
  void (async () => {
    const card = document.querySelector(`.player-card[data-player="${by}"]`);
    if (card && run === runId) {
      await sleep(rand(120, 260));
      await glide(centre(card, 0.5), run);
    }
    if (run !== runId) return;
    lastPos.set(by, { x: cursor!.x, y: cursor!.y });
    fade = setTimeout(() => el.classList.remove('on'), 350);
  })();
}

/** Onda de color que se expande donde se hace clic. */
function ring(x: number, y: number, color: string) {
  const r = document.createElement('i');
  r.className = 'ghost-ring';
  r.style.left = `${x}px`;
  r.style.top = `${y}px`;
  r.style.setProperty('--gc', color);
  overlayRoot().appendChild(r);
  setTimeout(() => r.remove(), 600);
}

type Pt = { x: number; y: number };
/** El puntero de un rival lleva ahora un edificio a su sitio (Placement.tsx). */
let carrying = false;

/**
 * El puntero de un rival coge una pieza (un edificio recién construido, que flota sobre el
 * tablero) y la lleva hasta su sitio: va hasta ella, la agarra, la arrastra en curva y la
 * suelta. `move` recoloca la pieza en cada fotograma (t de 0 a 1 del arrastre). Si no hay
 * puntero (pestaña sin capa, movimiento reducido), no hace nada: la pieza va sola.
 */
export async function ghostCarry(by: number, color: string, name: string, from: Pt, to: () => Pt | null, move: (p: Pt, t: number) => void): Promise<boolean> {
  const el = layer;
  if (!el || reducedMotion()) return false;
  carrying = true;
  try {
    clearTimeout(fade);
    const run = ++runId;
    el.style.setProperty('--gc', color);
    el.style.setProperty('--gc-ink', ink(color) ?? color);
    el.querySelector('.ghost-name')!.textContent = name;
    if (!cursor || cursor.by !== by || !el.classList.contains('on')) {
      const card = document.querySelector(`.player-card[data-player="${by}"]`);
      const start = lastPos.get(by) ?? (card ? centre(card, 0) : { x: innerWidth / 2, y: innerHeight / 2 });
      cursor = { ...start, by };
      place(start.x, start.y);
      void el.offsetWidth;
      el.classList.add('on');
      await sleep(rand(200, 350));
    }
    el.classList.remove('hand');
    await glide(from, run);
    // La agarra: manita apretada y una onda.
    el.classList.add('hand', 'down');
    ring(from.x, from.y, color);
    await sleep(rand(220, 320));
    const end = to();
    if (end && run === runId) {
      const dx = end.x - from.x, dy = end.y - from.y;
      const dist = Math.hypot(dx, dy);
      const ms = Math.min(1500, Math.max(650, 420 + dist * 1.2)) * rand(0.95, 1.1) * speedK();
      const bend = rand(0.06, 0.16) * (Math.random() < 0.5 ? -1 : 1);
      const c = { x: from.x + dx * 0.5 - dy * bend, y: from.y + dy * 0.5 + dx * bend };
      const t0 = await frame();
      for (let now = t0; now - t0 < ms; now = await frame()) {
        if (run !== runId) break;
        const t = easeInOut((now - t0) / ms);
        const u = 1 - t;
        const p = { x: u * u * from.x + 2 * u * t * c.x + t * t * end.x, y: u * u * from.y + 2 * u * t * c.y + t * t * end.y };
        place(p.x, p.y);
        move(p, t);
      }
      place(end.x, end.y);
      move(end, 1);
    }
    // La suelta en su sitio.
    el.classList.remove('down');
    await sleep(rand(160, 260));
    el.classList.remove('hand');
    lastPos.set(by, { x: cursor!.x, y: cursor!.y });
    fade = setTimeout(() => el.classList.remove('on'), 1600);
    return true;
  } finally {
    carrying = false;
  }
}

/**
 * El puntero de un rival pone una entrada: la pieza aparece sobre el tablero, la coge y la
 * lleva hasta su hueco, donde encaja girada como él.
 */
async function carryEntrance(by: number, color: string, name: string, hotel: HotelId, space: number, spaces: number[]) {
  const home = pieceHome();
  const target = slotsOnScreen(hotel, [space])[0];
  const host = document.querySelector('.game');
  if (!home || !target || !host || reducedMotion()) return;
  const { w, onBoard } = pieceSize(hotel, spaces.length ? spaces : [space]);
  const el = makePieceEl(w, (onBoard.h / onBoard.w) * w);
  const fit = onBoard.w / w;
  const end = nearAngle(-8, target.angle);
  const put = (p: Pt, t: number) => { el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${-8 + (end + 8) * t}deg) scale(${1.2 + (fit - 1.2) * t})`; };
  put(home, 0);
  host.appendChild(el);
  await sleep(380);
  // Al llegar al hueco, la pieza se funde con él: el hueco se pinta como la entrada.
  const slot = document.querySelector(`[data-ghost="slot-${space}"]`);
  await ghostCarry(by, color, name, home, () => ({ x: target.x, y: target.y }), (p, t) => {
    put(p, t);
    if (t > 0.85) { el.classList.add('snapped'); slot?.classList.add('snap'); }
  });
  el.remove();
  slot?.classList.remove('snap');
}

/** Pulsa: el puntero se hunde, sale una onda y el elemento recibe el clic de verdad. */
async function press(target: Element, at: { x: number; y: number }, quick = false) {
  const el = layer!;
  el.classList.add('down');
  target.classList.add('ghost-hit');
  ring(at.x, at.y, el.style.getPropertyValue('--gc'));
  await sleep(quick ? 70 : 140);
  // El clic llega al botón: así cambian su selección los paneles (hotel elegido, nº de
  // edificios, entrada…). La jugada en sí no se manda: el panel del rival es solo de mirar.
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
  el.classList.remove('down');
  setTimeout(() => target.classList.remove('ghost-hit'), 180);
  await sleep(quick ? 60 : 200);
}

async function typeInto(input: HTMLInputElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  set.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  for (let i = 1; i <= text.length; i++) {
    await sleep(rand(110, 210));
    set.call(input, text.slice(0, i));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await sleep(150);
}

// --- Tu propio puntero ---------------------------------------------------------

const ARROW = 'M3 2 L3 19 L7.6 14.8 L10.6 21.6 L13.7 20.2 L10.8 13.6 L17 13.4 Z';

// Manita (sobre lo que se puede pulsar): el índice arriba; la punta del dedo es el clic.
const HAND = 'M9 2.6c0-.9.7-1.6 1.6-1.6s1.6.7 1.6 1.6V9.5h.4V8.3c0-.9.7-1.6 1.6-1.6s1.6.7 1.6 1.6v1.9h.3V9.4c0-.9.7-1.5 1.5-1.5s1.5.6 1.5 1.5v1.5h.2c0-.8.6-1.3 1.3-1.3.8 0 1.4.6 1.4 1.4V16c0 3.6-2.8 6.6-6.4 6.6h-1.7c-2 0-3.7-.9-4.9-2.5l-3.6-4.9c-.5-.7-.4-1.7.3-2.2.7-.5 1.7-.4 2.2.3L9 15.6Z';

const cursorUrl = (path: string, color: string, hot: string, fallback: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="${path}" fill="${color}" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hot}, ${fallback}`;
};

/** El cursor del sistema, cambiado por la flecha de los rivales en tu color (y la manita). */
export function cursorCss(color: string) {
  return { arrow: cursorUrl(ARROW, color, '3 2', 'auto'), hand: cursorUrl(HAND, color, '11 1', 'pointer') };
}

/**
 * Tu nombre bajo tu puntero, como el de los rivales. (La flecha es el cursor de verdad,
 * cambiado por CSS: así no va con retraso; solo la etiqueta sigue al ratón.)
 * Solo con ratón: en pantallas táctiles no hay puntero.
 */
/** `waiting`: no te toca jugar (un reloj de arena delante de tu nombre; al tocarte, se quita). */
/** `out`: te has arruinado y sigues mirando: el nombre, tachado, y sin reloj de arena (ya no esperas turno). */
export function OwnCursor({ color, name, waiting = false, out = false }: { color: string; name: string; waiting?: boolean; out?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') { el.classList.remove('on'); return; }
      el.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      el.classList.add('on');
    };
    const leave = () => el.classList.remove('on');
    // Al hacer clic, la misma onda de tu color que sale con los clics de los rivales.
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      ring(e.clientX, e.clientY, el.style.getPropertyValue('--gc'));
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', down, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
    };
  }, []);
  return (
    <div ref={ref} className="ghost-cursor own" aria-hidden style={{ '--gc': color, '--gc-ink': ink(color) ?? color } as React.CSSProperties}>
      <span className={`ghost-name${waiting && !out ? ' waiting' : ''}${out ? ' out' : ''}`}>{name}</span>
    </div>
  );
}
