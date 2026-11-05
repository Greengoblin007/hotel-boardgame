import { ink } from './assets';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { spaceNumber, type Space, type SpaceKind } from '../game/board';
import type { BuildFace, GameState, Roll } from '../game/engine';
import { tr } from './i18n';
import { DICE_MS, diceMs, setThrowExtra, speedK } from './timing';
import { reducedMotion } from './motion';

// Dados en 3D con CSS: un cubo con sus seis caras que rueda y cae en el resultado.
// Cada tirada suma vueltas completas a la rotación anterior, así siempre gira hacia delante.

type Slot = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
const SLOTS: Slot[] = ['front', 'back', 'right', 'left', 'top', 'bottom'];

/** Rotación (grados X, Y) que deja cada cara mirando al frente. */
const FACING: Record<Slot, [number, number]> = {
  front: [0, 0], back: [0, 180], right: [0, -90], left: [0, 90], top: [-90, 0], bottom: [90, 0],
};

// Dado numérico: caras opuestas suman 7, como en un dado real.
const NUMBER_SLOT: Record<number, Slot> = { 1: 'front', 6: 'back', 3: 'right', 4: 'left', 5: 'top', 2: 'bottom' };
// Dado de permisos (como el original: caras blancas): 3 con punto verde, 1 con punto rojo, H y 2.
const BUILD_FACES: Record<Slot, BuildFace> = { front: 'green', back: 'green', right: 'green', left: 'red', top: 'H', bottom: 'double' };
const GREEN_SLOTS: Slot[] = ['front', 'back', 'right'];

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const BUILD_LABEL: Record<BuildFace, string> = { green: '', red: '', H: 'H', double: '2' };

type Rot = [number, number];
const IDLE: Rot = [-20, 25];

// Vuelo sobre el tablero: el dado sale de su sitio, rueda por el tablero dando botes, cae en
// el centro con el resultado, se queda un momento a la vista y vuelve. La caída coincide con
// el final del giro (DICE_MS), que es lo que espera el coche; la pausa y la vuelta van aparte.
const holdMs = () => 700 * speedK();
const backMs = () => 450 * speedK();
/** Todo el vuelo: caer (lo que tarde este dado), quedarse a la vista y volver. */
const flightMs = () => diceMs() + 100 + holdMs() + backMs();

function rotFor(slot: Slot | null, seq: number): Rot {
  if (!slot) return IDLE;
  // La orientación final depende solo de la cara; las vueltas, del nº de tirada
  // (que siempre crece), así cada tirada gira hacia delante y acaba en la cara justa.
  const [fx, fy] = FACING[slot];
  return [seq * 720 + (seq % 2) * 360 + fx, seq * 720 + fy];
}

function useCubeRotation(slot: Slot | null, seq: number) {
  const [roll, setRoll] = useState<{ from: Rot; to: Rot; key: number } | null>(null);
  const last = useRef<{ rot: Rot; seq: number }>({ rot: rotFor(slot, seq), seq });
  const rot = rotFor(slot, seq);
  useEffect(() => {
    // Solo se lanza con una tirada nueva: al montar (p. ej. al cargar una partida) el dado
    // ya está en su cara. (Comparar el nº de tirada aguanta el doble efecto del modo estricto.)
    if (seq === last.current.seq) return;
    const from = last.current.rot;
    last.current = { rot, seq };
    if (!slot) return;
    setRoll({ from, to: rot, key: seq });
    const t = setTimeout(() => setRoll(null), reducedMotion() ? diceMs() + 100 : flightMs());
    return () => clearTimeout(t);
  }, [slot, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rot, roll };
}

function Faces({ kind }: { kind: 'number' | 'build' }) {
  return (
    <>
      {/* Núcleo: un cubo macizo algo más pequeño, de esquinas vivas, dentro del dado. Tapa los
          huecos de las esquinas redondeadas de las caras (si no, al girar se veía el dado hueco). */}
      {SLOTS.map((s) => <i key={`core-${s}`} className={`core ${s}`} />)}
      {SLOTS.map((s) => {
        if (kind === 'build') {
          const face = BUILD_FACES[s];
          return (
            <div key={s} className={`face ${s} build ${face}`}>
              {face === 'green' || face === 'red' ? <span className="dot" /> : BUILD_LABEL[face]}
            </div>
          );
        }
        const n = Number(Object.keys(NUMBER_SLOT).find((k) => NUMBER_SLOT[Number(k)] === s));
        return (
          <div key={s} className={`face ${s}`}>
            {Array.from({ length: 9 }, (_, i) => <span key={i} className={PIPS[n].includes(i) ? 'pip' : ''} />)}
          </div>
        );
      })}
    </>
  );
}

// Lanzamiento, como fracciones del tiempo hasta caer: un vuelo largo desde el panel y botes
// cada vez más cortos y bajos (cada uno ~60 % del anterior, como un dado de verdad), luego
// un último rodar arrastrándose y un pequeño balanceo al quedarse quieto.
const ARCS: [number, number][] = [[0, 0.3], [0.3, 0.5], [0.5, 0.62], [0.62, 0.69], [0.69, 0.735]];
const ROLL_END = 0.9;
// Giro y avance frenan como con rozamiento: rapidísimos al soltarlo y cada vez más lentos
// (velocidad que decae exponencialmente) hasta pararse al final del rodar.
const SPIN_DECAY = 3.6;
const SLIDE_DECAY = 2.8;
const THROWN_SLIDE_DECAY = 4.4;
const decay = (t: number, k: number) => (1 - Math.exp(-k * Math.min(1, t))) / (1 - Math.exp(-k));

/**
 * Lanzamiento con un gesto: dónde se soltó el dado, hacia dónde (unitario) y con qué fuerza
 * (0..1). Lo deja el dado al soltarlo y lo recoge su vuelo (si llega enseguida: la tirada
 * va y vuelve del servidor). El resultado no cambia: sigue siendo del dado.
 */
type Throw = { x: number; y: number; dx: number; dy: number; power: number; at: number };
let lastThrow: Throw | null = null;
function takeThrow(): Throw | null {
  const t = lastThrow;
  lastThrow = null;
  return t && performance.now() - t.at < 2500 ? t : null;
}

/** Lo que conserva el dado de su impulso en cada choque contra un borde (poco: golpe seco). */
const RESTITUTION = 0.55;

type Rect = { left: number; top: number; width: number; height: number };

/**
 * Camino de un dado lanzado, como en una bandeja de dados: el tablero tiene paredes. Si se
 * soltó fuera, primero vuela hasta el tablero en la dirección del gesto (o hacia él, si se
 * lanzó hacia otro lado); dentro, rueda en línea recta tanto como fuerte fue el gesto y
 * rebota en los bordes (sale con el mismo ángulo con que llegó), perdiendo impulso en cada
 * choque. Siempre se para en el tablero. Devuelve lo recorrido en cada choque y `at(s)`:
 * dónde está tras recorrer s px.
 */
function bouncePath(t: Throw, die: number, rnd: (a: number) => number, board: Rect) {
  const m = die * 0.6 + 6;
  const minX = board.left + m, maxX = board.left + board.width - m;
  const minY = board.top + m, maxY = board.top + board.height - m;
  const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  // (Un pelín desviado: nadie lanza dos veces igual.)
  const a0 = Math.atan2(t.dy, t.dx) + rnd(0.08);
  let dx = Math.cos(a0), dy = Math.sin(a0);
  let x = t.x, y = t.y;
  const pts = [{ x, y, s: 0 }];
  let s = 0;
  if (!inside(x, y)) {
    // Fuera del tablero: hasta donde la dirección del gesto entra en él (si no entra, hacia el centro).
    const hit = enterRect(x, y, dx, dy, minX, maxX, minY, maxY);
    let ex: number, ey: number;
    if (hit) { ex = hit[0]; ey = hit[1]; } else {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const d = Math.hypot(cx - x, cy - y) || 1;
      dx = (cx - x) / d; dy = (cy - y) / d;
      const h2 = enterRect(x, y, dx, dy, minX, maxX, minY, maxY);
      ex = h2 ? h2[0] : Math.min(maxX, Math.max(minX, x)); ey = h2 ? h2[1] : Math.min(maxY, Math.max(minY, y));
    }
    s += Math.hypot(ex - x, ey - y);
    x = ex; y = ey;
    pts.push({ x, y, s });
  }
  let left = Math.min(board.width, board.height) * (0.15 + 1.8 * t.power);
  const bounces: { at: number; force: number; spin: number }[] = [];
  for (let i = 0; i < 10 && left > 0.5; i++) {
    const tx = dx > 0 ? (maxX - x) / dx : dx < 0 ? (minX - x) / dx : Infinity;
    const ty = dy > 0 ? (maxY - y) / dy : dy < 0 ? (minY - y) / dy : Infinity;
    const wall = Math.max(0, Math.min(tx, ty));
    if (left <= wall) { x += dx * left; y += dy * left; s += left; pts.push({ x, y, s }); break; }
    x += dx * wall; y += dy * wall; s += wall; pts.push({ x, y, s });
    // Fuerza del golpe: lo que le queda de impulso y lo de frente que choca.
    const head = tx <= ty ? Math.abs(dx) : Math.abs(dy);
    bounces.push({ at: s, force: Math.min(1, (left / Math.min(board.width, board.height)) * head * 2), spin: (Math.random() < 0.5 ? -1 : 1) * 120 });
    if (tx <= ty) dx = -dx;
    if (ty <= tx) dy = -dy;
    left = (left - wall) * RESTITUTION;
  }
  const total = s || 1;
  const at = (d: number): [number, number] => {
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      if (d <= q.s || i === pts.length - 1) {
        const k = q.s > p.s ? Math.min(1, Math.max(0, (d - p.s) / (q.s - p.s))) : 1;
        return [p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k];
      }
    }
    return [pts[0].x, pts[0].y];
  };
  return { pts, bounces, total, at };
}

/** Dónde entra en el rectángulo un rayo que sale de (x, y) hacia (dx, dy); null si no entra. */
function enterRect(x: number, y: number, dx: number, dy: number, minX: number, maxX: number, minY: number, maxY: number): [number, number] | null {
  let t0 = 0, t1 = Infinity;
  for (const [p, d, lo, hi] of [[x, dx, minX, maxX], [y, dy, minY, maxY]] as const) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return null; continue; }
    let a = (lo - p) / d, b = (hi - p) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return [x + dx * t0, y + dy * t0];
}

/** Copia del dado que vuela por encima de todo (el panel de los dados recorta lo que sale de él). */
function FlyingCube({ kind, from, to, origin }: { kind: 'number' | 'build'; from: Rot; to: Rot; origin: HTMLElement }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const [box] = useState(() => origin.getBoundingClientRect());
  // El lanzamiento con el gesto, recogido una sola vez (el efecto puede repetirse).
  const throwRef = useRef<Throw | null | undefined>(undefined);
  useLayoutEffect(() => {
    const el = wrap.current, die = cube.current, sh = shadow.current;
    const board = document.querySelector('.board')?.getBoundingClientRect();
    if (!el || !die || !sh || !board) return;
    const size = box.width;
    // Sobre el tablero, del tamaño del dado de permisos (.permit-die: max(28px, 5.5 % del
    // tablero)): en el móvil el del panel es mucho más grande que el tablero. Encoge al
    // salir y recupera su tamaño al volver.
    const onBoard = Math.min(1, Math.max(28, board.width * 0.055) / size);
    // Cada tirada cae en un punto al azar del tablero (lejos de los bordes, para que se vea
    // entero) y llega por una curva distinta. Lanzado con un gesto (takeThrow), sale de donde
    // se soltó y va hacia donde se lanzó: más lejos y con más botes cuanto más fuerte.
    const rnd = (a: number) => (Math.random() * 2 - 1) * a;
    const bx = box.left + size / 2, by = box.top + size / 2; // su sitio en el panel
    if (throwRef.current === undefined) throwRef.current = takeThrow();
    const thrown = throwRef.current;
    // Lanzado con un gesto: rueda en línea recta en la dirección del gesto y, si llega a un
    // borde de la pantalla, rebota (sale con el mismo ángulo con que llegó, como una bola de
    // billar) perdiendo parte del impulso en cada choque. `bounces`: dónde choca (en px recorridos).
    const path = thrown ? bouncePath(thrown, size * onBoard, rnd, board) : null;
    const ox = path ? path.pts[0].x : bx, oy = path ? path.pts[0].y : by;
    const tx = board.left + board.width * (0.5 + rnd(0.36)), ty = board.top + board.height * (0.5 + rnd(0.36));
    const dist = Math.hypot(tx - ox, ty - oy) || 1;
    const nx = -(ty - oy) / dist, ny = (tx - ox) / dist; // perpendicular a la dirección
    const bend = rnd(0.18) * dist;
    const cx = (ox + tx) / 2 + nx * bend, cy = (oy + ty) / 2 + ny * bend;
    const ground = (u: number): [number, number] => {
      if (path) return path.at(u * path.total);
      const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
      return [a * ox + b * cx + c * tx, a * oy + b * cy + c * ty];
    };
    const H0 = board.height * (thrown ? 0.1 + 0.12 * thrown.power : 0.16);
    const zSpin = (Math.random() < 0.5 ? -1 : 1) * (300 + Math.random() * 240);
    // Giro del lanzamiento: lo justo para llegar a la cara final más unas vueltas al azar.
    // Se mide desde la cara de partida (módulo 360°): si no, el dado de permisos, que se tira
    // pocas veces, acumulaba la diferencia de nº de tirada y giraba muchísimo más deprisa.
    const sign = () => (Math.random() < 0.5 ? -1 : 1);
    const spin = (a: number, b: number, turns: number) => {
      const s = sign(), d = (((b - a) % 360) + 360) % 360; // 0..359 hacia delante
      return a + (s > 0 ? d : d - 360) + s * 360 * turns;
    };
    // Muchas vueltas para los dos dados por igual: salen girando muy deprisa y frenan al caer.
    const end: Rot = [spin(from[0], to[0], 7 + Math.floor(Math.random() * 2)), spin(from[1], to[1], 5 + Math.floor(Math.random() * 2))];
    const land = diceMs() + 100, hold = land + holdMs(), back = backMs();
    // Lanzado fuerte: al final se mece más rato y más sobre la arista antes de asentarse.
    const power = thrown?.power ?? 0;
    const rollEnd = ROLL_END - 0.12 * power;
    const rockDeg = 7 + 8 * power, rockTurns = 3 + 2 * power;
    const t0 = performance.now();
    let raf = 0, last = ground(1);

    const place = (gx: number, gy: number, h: number, rx: number, ry: number, rz: number, q = onBoard) => {
      const lift = h / H0; // 0 en el suelo, ~1 en lo más alto del vuelo
      // Más alto = un poco más cerca de la cámara (algo más grande); la sombra se queda en el suelo.
      // (El bote nunca lo saca por arriba de la pantalla: pegado al borde, salta menos.)
      const up = Math.min(h, Math.max(0, gy - size * q * 0.6 - 4));
      el.style.transform = `translate(${gx - bx}px, ${gy - by - up}px) scale(${q * (1 + lift * 0.18)})`;
      die.style.transform = `rotateZ(${rz}deg) rotateX(${rx}deg) rotateY(${ry}deg)`;
      sh.style.transform = `translate(${gx - size / 2}px, ${gy + size * 0.32 * q}px) scale(${q * (1 - lift * 0.35)})`;
      sh.style.opacity = String(0.55 - lift * 0.35);
    };

    const frame = (now: number) => {
      const ms = now - t0;
      if (ms < land) {
        const t = ms / land;
        // Avance sobre el tablero: deprisa al lanzarlo y frenando (rozamiento) hasta pararse.
        // (Lanzado con un gesto, sale disparado: más deprisa al principio, choques secos.)
        const u = decay(t / rollEnd, path ? THROWN_SLIDE_DECAY : SLIDE_DECAY);
        const [gx, gy] = ground(u);
        // Altura: el primer vuelo sale del panel; cada bote es una parábola más baja.
        let h = 0;
        for (let i = 0; i < ARCS.length; i++) {
          const [a, b] = ARCS[i];
          if (t >= a && t < b) {
            const k = (t - a) / (b - a);
            const span = (b - a) / 0.3;
            h = H0 * span * span * 4 * k * (1 - k);
            break;
          }
        }
        // Cada choque contra un borde: un saltito y un golpe de giro, que se apagan enseguida.
        let jolt = 0;
        if (path) {
          const cur = u * path.total, span = Math.max(8, path.total * 0.03);
          for (const b of path.bounces) {
            const k = (cur - b.at) / span;
            if (k < 0 || k >= 1) continue;
            h += H0 * 0.45 * b.force * 4 * k * (1 - k);
            jolt += b.spin * b.force * (1 - k);
          }
        }
        const g = decay(t / rollEnd, SPIN_DECAY);
        // Al quedarse quieto se mece un poco sobre la arista antes de asentarse (unos grados).
        const k = t > rollEnd ? (t - rollEnd) / (1 - rollEnd) : 0;
        const rock = k ? rockDeg * Math.sin(k * Math.PI * rockTurns) * (1 - k) : 0;
        const q = 1 + (onBoard - 1) * Math.min(1, u / 0.4);
        place(gx, gy, h, from[0] + (end[0] - from[0]) * g + rock, from[1] + (end[1] - from[1]) * g, zSpin * (1 - g) + jolt, q);
        last = [gx, gy];
      } else if (ms < hold) {
        place(last[0], last[1], 0, end[0], end[1], 0);
      } else {
        // Vuelta al panel: se recoge con un arco suave, sin girar.
        const k = Math.min(1, (ms - hold) / back);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        place(last[0] + (bx - last[0]) * e, last[1] + (by - last[1]) * e, H0 * 0.35 * Math.sin(Math.PI * e), end[0], end[1], 0, onBoard + (1 - onBoard) * e);
        if (k >= 1) return;
      }
      raf = requestAnimationFrame(frame);
    };
    place(ox, oy, 0, from[0], from[1], 0, 1);
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <>
      <div ref={shadow} className="die3d-ground-shadow" style={{ width: box.width }} aria-hidden />
      <div ref={wrap} className="die3d-flight" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} aria-hidden>
        <div className="die3d-scene active" style={{ margin: 0, '--s': `${box.width}px` } as React.CSSProperties}>
          <div ref={cube} className={`die3d manual ${kind}`} style={{ transform: `rotateX(${from[0]}deg) rotateY(${from[1]}deg)` }}>
            <Faces kind={kind} />
          </div>
        </div>
      </div>
    </>,
    // (Dentro de la partida, que ordena sus capas: el dado vuela por debajo de la bandeja de pago.)
    document.querySelector('.game') ?? document.body,
  );
}

// Llamada a tirar: cuando toca pulsar el dado (y solo entonces), gira solo, despacio y sin
// parar, sobre un eje que va cambiando al azar, así va enseñando todas sus caras.
// Si no, está quieto enseñando la última tirada.
const IDLE_DELAY_MS = 900;
const IDLE_RAMP_MS = 2500;

function useIdleTumble(el: React.RefObject<HTMLDivElement | null>, on: boolean) {
  useEffect(() => {
    const node = el.current;
    if (!node || !on || reducedMotion()) return;
    // Con «Pantalla: CRT» cada cambio repinta la página entera: el giro se actualiza a ~15 fps
    // (es lento, apenas se nota) en vez de a 60.
    const crt = document.documentElement.classList.contains('crt');
    let raf = 0, rx = 0, ry = 0, rz = 0, prev = 0, start = 0, shown = 0;
    // Velocidades (°/s) que suben y bajan con fases al azar: el giro nunca se repite igual.
    const ph = Array.from({ length: 6 }, () => Math.random() * Math.PI * 2);
    const dir = Array.from({ length: 3 }, () => (Math.random() < 0.5 ? -1 : 1));
    const frame = (now: number) => {
      if (!start) { start = now; prev = now; node.style.transition = 'none'; }
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      const t = (now - start) / 1000;
      const ramp = Math.min(1, (now - start) / IDLE_RAMP_MS);
      rx += dir[0] * ramp * (105 + 45 * Math.sin(t * 0.37 + ph[0]) + 25 * Math.sin(t * 0.91 + ph[1])) * dt;
      ry += dir[1] * ramp * (90 + 40 * Math.sin(t * 0.29 + ph[2]) + 20 * Math.sin(t * 0.73 + ph[3])) * dt;
      rz += dir[2] * ramp * (25 * Math.sin(t * 0.21 + ph[4]) + 12 * Math.sin(t * 0.53 + ph[5])) * dt;
      if (!crt || now - shown >= 66) { shown = now; node.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`; }
      raf = requestAnimationFrame(frame);
    };
    const t = setTimeout(() => { raf = requestAnimationFrame(frame); }, IDLE_DELAY_MS);
    return () => {
      clearTimeout(t); cancelAnimationFrame(raf);
      // Vuelve a su cara por el camino corto (sin deshacer todas las vueltas dadas).
      const m = (a: number) => ((a % 360) + 540) % 360 - 180;
      node.style.transition = 'none';
      node.style.transform = `rotateX(${m(rx)}deg) rotateY(${m(ry)}deg) rotateZ(${m(rz)}deg)`;
      void node.offsetWidth;
      node.style.transition = 'transform 0.6s ease-out';
      node.style.transform = '';
    };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Lo que hay que arrastrar para que cuente como lanzamiento (si no, es un toque). */
const DRAG_MIN = 10;

/**
 * Coger el dado y lanzarlo con un gesto: al arrastrarlo sale de su sitio y va pegado al
 * dedo (o al ratón) por toda la pantalla (HeldDie); al soltarlo, la velocidad del final del
 * gesto da la dirección y la fuerza del lanzamiento (lastThrow, para su vuelo, que sale de
 * ahí mismo) y se tira. Un toque sin arrastrar sigue siendo un clic normal.
 */
function useThrowGesture(scene: React.RefObject<HTMLDivElement | null>, press?: () => void) {
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; pts: { x: number; y: number; t: number }[]; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [held, setHeld] = useState<{ x: number; y: number; size: number } | null>(null);
  const heldEl = useRef<HTMLDivElement | null>(null);
  const at = useRef({ x: 0, y: 0 });
  /** Coloca el dado cogido (centro en x, y), algo inclinado hacia donde se mueve. */
  const carry = (x: number, y: number, vx = 0) => {
    at.current = { x, y };
    const el = heldEl.current;
    if (el) el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${Math.max(-25, Math.min(25, vx * 14))}deg)`;
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!press || (e.pointerType === 'mouse' && e.button !== 0)) return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      const r = scene.current?.getBoundingClientRect();
      // Se agarra por donde se toca: el centro del dado guarda su distancia al dedo.
      const ox = r ? r.left + r.width / 2 - e.clientX : 0, oy = r ? r.top + r.height / 2 - e.clientY : 0;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox, oy, pts: [{ x: e.clientX, y: e.clientY, t: performance.now() }], moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const now = performance.now();
      d.pts.push({ x: e.clientX, y: e.clientY, t: now });
      while (d.pts.length > 2 && now - d.pts[0].t > 120) d.pts.shift();
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_MIN) {
        d.moved = true;
        const r = scene.current?.getBoundingClientRect();
        setHeld({ x: e.clientX + d.ox, y: e.clientY + d.oy, size: r?.width ?? 46 });
      }
      if (d.moved) {
        const a = d.pts[0];
        carry(e.clientX + d.ox, e.clientY + d.oy, (e.clientX - a.x) / Math.max(16, now - a.t));
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      drag.current = null;
      if (!d.moved) return; // un toque: lo hace el clic
      // Dirección y fuerza: la velocidad de los últimos ~120 ms (si se soltó parado, apenas rueda).
      const a = d.pts[0], b = d.pts[d.pts.length - 1];
      const dt = Math.max(16, b.t - a.t);
      let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
      if (Math.hypot(vx, vy) < 0.05) { vx = (e.clientX - d.x) / 1500; vy = (e.clientY - d.y) / 1500; }
      const speed = Math.hypot(vx, vy) || 1;
      const power = Math.min(1, Math.max(0.08, speed / 2.2));
      lastThrow = { x: at.current.x, y: at.current.y, dx: vx / speed, dy: vy / speed, power, at: performance.now() };
      // Cuanto más fuerte, más rato rueda antes de asentarse (y todo lo demás lo espera).
      setThrowExtra(Math.round(power * power * 1200));
      // (El clic que llega tras soltar no vuelve a tirar; en táctil a veces no llega: caduca.)
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 400);
      press?.();
      // Se queda donde se soltó hasta que empiece su vuelo (online, la tirada va y vuelve del
      // servidor); si no llega, vuelve a su sitio.
      setTimeout(() => setHeld(null), 1500);
    },
    onPointerCancel: () => { drag.current = null; setHeld(null); },
  };
  const click = () => {
    if (swallowClick.current) { swallowClick.current = false; return; }
    press?.();
  };
  return { held, heldEl, handlers, click, drop: () => setHeld(null) };
}

/** El dado cogido con la mano, fuera de su sitio: va donde vaya el puntero. */
function HeldDie({ kind, rot, held, elRef }: { kind: 'number' | 'build'; rot: Rot; held: { x: number; y: number; size: number }; elRef: React.MutableRefObject<HTMLDivElement | null> }) {
  return createPortal(
    <div ref={elRef} className="die3d-held" aria-hidden
      style={{ width: held.size * 1.15, height: held.size * 1.15, transform: `translate(${held.x}px, ${held.y}px) translate(-50%, -50%)` }}>
      <div className="die3d-scene active" style={{ margin: 0, '--s': `${held.size * 1.15}px` } as React.CSSProperties}>
        <div className={`die3d ${kind}`} style={{ transform: `rotateX(${rot[0]}deg) rotateY(${rot[1]}deg)` }}>
          <Faces kind={kind} />
        </div>
      </div>
    </div>,
    document.querySelector('.game') ?? document.body,
  );
}

function Cube({ kind, slot, seq, active, onRoll, label }: {
  kind: 'number' | 'build'; slot: Slot | null; seq: number; active: boolean;
  /** Si toca tirar a quien mira la pantalla: el dado late y se tira pulsándolo. */
  onRoll?: () => void; label?: string;
}) {
  const { rot, roll } = useCubeRotation(slot, seq);
  const scene = useRef<HTMLDivElement>(null);
  const fly = !!roll && !reducedMotion() && !!scene.current && !!document.querySelector('.board');
  const press = onRoll && !roll ? onRoll : undefined;
  const sway = useRef<HTMLDivElement>(null);
  useIdleTumble(sway, !!press);
  const grab = useThrowGesture(scene, press);
  // Al empezar el vuelo, el dado cogido desaparece (la copia que vuela sale de ahí mismo).
  useEffect(() => { if (roll) grab.drop(); }, [roll?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={scene} className={`die3d-scene${roll && !fly ? ' rolling' : ''}${active ? ' active' : ''}${fly || grab.held ? ' away' : ''}${press ? ' tap' : ''}${grab.held ? ' grabbed' : ''}`}
      style={{ '--roll': `${DICE_MS + 100}ms` } as React.CSSProperties}
      {...(press ? {
        role: 'button', tabIndex: 0, title: label, 'aria-label': label, onClick: grab.click, ...grab.handlers,
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } },
      } : {})}>
      {fly && <FlyingCube key={roll.key} kind={kind} from={roll.from} to={roll.to} origin={scene.current!} />}
      {grab.held && <HeldDie kind={kind} rot={rot} held={grab.held} elRef={grab.heldEl} />}
      {/* Cuando toca pulsarlo, el dado gira solo (useIdleTumble). */}
      <div ref={sway} className={`die3d-sway ${kind}`}>
        <div className={`die3d ${kind}`} style={{ transform: `rotateX(${rot[0]}deg) rotateY(${rot[1]}deg)` }}>
          <Faces kind={kind} />
        </div>
      </div>
    </div>
  );
}

/** Pieza bajo los dados con el icono de la casilla donde está el jugador del turno. */
const spaceLabel = (k: SpaceKind) => ({
  start: tr('Aparcamiento', 'Car park'), arrow: tr('Salida', 'Start'), buy: tr('Compra de terreno', 'Buy land'), build: tr('Permiso de obra', 'Building permit'),
  freeEntrance: tr('Entrada gratis', 'Free entrance'), freeBuild: tr('Construye una fase gratis', 'Build one phase for free'),
})[k];

function SpaceTile({ space, dim }: { space: Space; dim: boolean }) {
  // Mientras el dado rueda y el coche avanza, la pieza queda vacía: el icono aparece
  // solo cuando el coche ha aterrizado en su casilla final.
  if (dim) return <div className="space-tile empty" />;
  return (
    <div className="space-tile" title={space.index === 0 ? spaceLabel('start') : `${tr('Casilla', 'Space')} ${spaceNumber(space.index)}: ${spaceLabel(space.kind)}`}>
      {space.kind === 'start'
        ? <span className="parking">P</span>
        : <img key={space.index} src={`/sprites/spaces/${space.kind}.png`} alt={spaceLabel(space.kind)} draggable={false} />}
    </div>
  );
}

/** Ayuntamiento en el tablero (px de 1254): ahí descansa el dado de permisos, como en el juego. */
const TOWN_HALL = { x: 433, y: 985 };

/** Dado de permisos de obra, encima del Ayuntamiento; se tira pulsándolo cuando toca. */
export function PermitDie({ roll, seq, onRoll, label }: { roll: Roll | null; seq: number; onRoll?: () => void; label?: string }) {
  const buildRef = useRef<{ slot: Slot; seq: number } | null>(null);
  if (roll && roll.kind === 'build' && buildRef.current?.seq !== seq) {
    const slot = roll.face === 'green' ? GREEN_SLOTS[seq % 3] : (Object.keys(BUILD_FACES) as Slot[]).find((s) => BUILD_FACES[s] === roll.face)!;
    buildRef.current = { slot, seq };
  }
  return (
    // Un clic en el dado no debe abrir la ficha del hotel que haya debajo.
    <div className={`permit-die${onRoll ? ' ready' : ''}`} style={{ left: `${(TOWN_HALL.x / 1254) * 100}%`, top: `${(TOWN_HALL.y / 1254) * 100}%` }}
      onClick={(e) => e.stopPropagation()} onMouseMove={(e) => e.stopPropagation()}>
      <Cube kind="build" slot={buildRef.current?.slot ?? null} seq={buildRef.current?.seq ?? 0} active onRoll={onRoll} label={label} />
    </div>
  );
}

export function DiceView({ roll, seq, players, turn, space, settling = false, onRoll, rollLabel }: {
  roll: Roll | null; seq: number; players: GameState['players'];
  /** Quien tiene el turno («Dados», antes de tirar, va en su color). */
  turn?: number;
  /** Tirar el dado numérico pulsándolo (tirada inicial, de avance o de noches). */
  onRoll?: () => void; rollLabel?: string;
  /** Casilla del jugador del turno (se atenúa mientras el coche va de camino). */
  space?: Space; settling?: boolean;
}) {
  // Cada dado recuerda su último resultado aunque la última tirada fuera del otro.
  const numberRef = useRef<{ slot: Slot; seq: number } | null>(null);
  if (roll && roll.kind !== 'build' && numberRef.current?.seq !== seq) {
    numberRef.current = { slot: NUMBER_SLOT[roll.value], seq };
  }
  // El resultado (texto y casilla) no se enseña hasta que el dado aterriza.
  const [landedSeq, setLandedSeq] = useState(seq);
  useEffect(() => {
    if (seq === landedSeq) return;
    const t = setTimeout(() => setLandedSeq(seq), diceMs() + 100);
    return () => clearTimeout(t);
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const rolling = !!roll && seq !== landedSeq;
  const who = roll ? players[roll.by] : null;
  const caption = rolling ? tr('Tirando…', 'Rolling…')
    : !roll ? tr('Dados', 'Dice')
    : roll.kind === 'move' ? tr('Avanza {n}', 'Moves {n}', { n: roll.value })
    : roll.kind === 'order' ? tr('Saca un {n}', 'Rolls a {n}', { n: roll.value })
    : roll.kind === 'nights' ? `${roll.value} ${roll.value === 1 ? tr('noche', 'night') : tr('noches', 'nights')}`
    : tr('Permiso', 'Permit');
  return (
    <div className="panel dice-panel">
      <Cube kind="number" slot={numberRef.current?.slot ?? null} seq={numberRef.current?.seq ?? 0} active={!!onRoll || (!!roll && roll.kind !== 'build')}
        onRoll={onRoll} label={rollLabel} />
      {space && <SpaceTile space={space} dim={settling || rolling} />}
      {/* En el color de quien ha tirado, como su nombre (sin tirada, «Dados», de quien tiene el turno). */}
      <small className="dice-caption" style={{ color: ink((who ?? (turn !== undefined ? players[turn] : null))?.color) }}>{caption}</small>
      {who && <b style={{ color: ink(who.color) }}>{who.name}</b>}
    </div>
  );
}
