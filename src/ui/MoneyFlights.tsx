import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ghostCarry } from './Ghost';
import { byHand } from './playMode';
import { BOARD_PX } from '../game/board';
import type { GameState } from '../game/engine';
import { DENOMS, breakdown, emptyNotes, total, type Denom, type Notes } from '../game/wallet';
import { reducedMotion } from './motion';
import { fmt, moneyImage } from './assets';
import { HOP_MS, diceMs, speedK } from './timing';
import { tr } from './i18n';
import { isNextAction } from './useGameSounds';
import { sfx } from './sound';

/** Dónde está el Banco en el tablero (px de 1254): origen o destino de lo que paga o cobra la banca. */
const BANK_AT = { x: 530, y: 125 };
const flightMs = () => 3200 * speedK();

/** Cuántos billetes se dibujan como mucho en un fajo que vuela (más, no se distinguen). */
const MAX_DRAWN = 8;

/** Un fajo abierto en abanico: cada billete (los de más valor, encima) con su giro. */
function fanOf(notes: Notes): { d: Denom; style: string }[] {
  const drawn = DENOMS.flatMap((d) => Array.from({ length: notes[d] }, () => d)).slice(0, MAX_DRAWN).reverse();
  return drawn.map((d, i) => {
    const k = i - (drawn.length - 1) / 2;
    return { d, style: `translate(${k * 7}px, ${-Math.abs(k) * 2}px) rotate(${k * 5}deg)` };
  });
}

/**
 * Los billetes que entrega `who` en esta jugada (los que tenía antes y ya no), si cuadran con
 * lo que entrega; si no (varios pagos a la vez, o el Banco), el importe en los billetes más
 * grandes posibles.
 */
function handedNotes(before: Notes | undefined, after: Notes | undefined, amount: number): Notes {
  if (before && after) {
    const out = emptyNotes();
    for (const d of DENOMS) out[d] = Math.max(0, before[d] - after[d]);
    if (total(out) === amount) return out;
  }
  return breakdown(amount);
}

// --- El dinero de las fichas va con los billetes -----------------------------------------
// Lo que se cobra no se suma en la ficha hasta que le llegan los billetes, y lo que se paga no se
// resta hasta que salen: mientras, cada ficha muestra su dinero con un ajuste y los billetes que
// tenía antes de la jugada (hasta que no le quede nada en vuelo).
type Held = { cash: number; notes: Notes; n: number };
const held = new Map<number, Held>();
const heldSubs = new Set<() => void>();
const notify = () => heldSubs.forEach((f) => f());
/** Retiene `amount` en la ficha de `who` (sus billetes, los de antes: `notes`). */
function freeze(who: number | null, amount: number, notes: Notes | undefined) {
  if (who === null || !notes) return;
  const h = held.get(who);
  if (h) { h.cash += amount; h.n++; } else held.set(who, { cash: amount, notes, n: 1 });
  notify();
}
/** Lo suelta (los billetes han salido o llegado): `amount` se suma ya a lo que se ve. */
function release(who: number | null, amount: number) {
  const h = who === null ? undefined : held.get(who);
  if (!h || who === null) return;
  h.cash += amount;
  if (--h.n <= 0) held.delete(who);
  notify();
}
function clearHeld() { if (held.size) { held.clear(); notify(); } }
const subscribe = (f: () => void) => { heldSubs.add(f); return () => { heldSubs.delete(f); }; };
/** Lo que hay que sumar al dinero de un jugador para mostrarlo (billetes aún en vuelo). */
export const useHeldCash = (who: number) => useSyncExternalStore(subscribe, () => held.get(who)?.cash ?? 0);
/** Los billetes que mostrar mientras tiene dinero en vuelo (los de antes); null si ninguno. */
export const useHeldNotes = (who: number) => useSyncExternalStore(subscribe, () => held.get(who)?.notes ?? null);

/**
 * Billetes que vuelan en cada pago: de la ficha de quien paga a la de quien cobra
 * (o desde/hacia el Banco del tablero), con el importe. Se dibujan con la Web Animations
 * API en una capa fija sobre toda la pantalla, sin volver a pintar React.
 */
export function MoneyFlights({ state, mine }: { state: GameState; mine?: (id: number) => boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  // Lo que se cobra en el Banco espera ahí a que lo recojan (BankPickup).
  const [pickup, setPickup] = useState<Pickup | null>(null);
  const pending = useRef<Pickup | null>(null);
  const prev = useRef<GameState | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => { timers.current.forEach(clearTimeout); clearHeld(); }, []);

  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    // Un salto (cargar, reconectar…): nada en vuelo, cada ficha con su dinero.
    if (!p || !isNextAction(p, state)) { clearHeld(); pending.current = null; setPickup(null); return; }
    const rolled = state.rollSeq !== p.rollSeq;
    const bank = state.fx.find((e) => e.t === 'bank');
    let k = 0;
    for (const e of state.fx) {
      if (e.t !== 'money') continue;
      // Mismo ritmo que los sonidos: el Banco al cruzar su línea; lo demás, al caer el dado.
      const fromBank = e.from === null && bank && bank.t === 'bank';
      const dice = diceMs();
      const at = fromBank ? dice + (bank.step - 1) * HOP_MS + HOP_MS / 2 : rolled ? dice + 100 : 0;
      // Si se pasa del importe, vuela lo que entrega y, a media ida, vuelve el cambio
      // (de quien cobra o, si no lo tenía justo, del Banco).
      const start = at + k++ * 400;
      // Lo del Banco no vuela solo: se queda en el Banco hasta que lo recojan (tú, tocándolo
      // o arrastrándolo a tu ficha; un rival, con su puntero).
      if (reducedMotion()) continue;
      // Quien paga lo ve salir al despegar los billetes; quien cobra, al llegarle.
      const pays = e.from, gets = e.to, net = e.amount;
      freeze(pays, net, pays === null ? undefined : p.players[pays]?.notes);
      freeze(gets, -net, gets === null ? undefined : p.players[gets]?.notes);
      if (fromBank && e.to !== null) {
        const to = e.to, amount = e.amount;
        // (En modo dinámico, lo tuyo va directo a tu ficha; lo de los rivales, con su puntero.)
        const own = mine?.(to) ?? false;
        if (own && !byHand()) { timers.current = [...timers.current.slice(-30), setTimeout(() => fly(e.from, e.to, e.amount, false, undefined, () => release(to, amount)), start)]; continue; }
        timers.current = [...timers.current.slice(-30), setTimeout(() => {
          // (Si quedaba otro por recoger, ese se da por recogido: si no, su dinero no llegaría a la ficha.)
          if (pending.current) release(pending.current.to, pending.current.amount);
          pending.current = { key: `${state.fxSeq}-${to}`, to, amount, manual: own };
          setPickup(pending.current);
        }, start)];
        continue;
      }
      const handed = e.handed ?? e.amount;
      const notes = pays === null ? breakdown(handed) : handedNotes(p.players[pays]?.notes, state.players[pays]?.notes, handed);
      const ids = [setTimeout(() => { release(pays, -net); fly(e.from, e.to, handed, !!e.isChange, undefined, () => release(gets, net), notes); }, start)];
      if (e.change) {
        const back = e.bankChange ? null : e.to;
        ids.push(setTimeout(() => fly(back, e.from, e.change!, true), start + flightMs() * 0.6));
        k++;
      }
      timers.current = [...timers.current.slice(-30), ...ids];
    }
  }, [state]);

  function point(who: number | null): { x: number; y: number } | null {
    if (who === null) {
      const b = document.querySelector('.board')?.getBoundingClientRect();
      if (!b) return null;
      return { x: b.left + (BANK_AT.x / BOARD_PX) * b.width, y: b.top + (BANK_AT.y / BOARD_PX) * b.height };
    }
    const card = document.querySelector(`.player-card[data-player="${who}"] .cash`)?.getBoundingClientRect();
    return card ? { x: card.left + card.width / 2, y: card.top + card.height / 2 } : null;
  }

  /** `landed`: se llama al llegar los billetes (o al momento, si no pueden volar). */
  function fly(from: number | null, to: number | null, amount: number, change = false, fromAt?: { x: number; y: number }, landed?: () => void, notes = breakdown(amount)) {
    const host = layer.current;
    let a = fromAt ?? point(from);
    let b = point(to);
    if (reducedMotion() || !host || !a || !b) { landed?.(); return; }
    const el = document.createElement('div');
    el.className = `money-fly${change ? ' change' : ''}`;
    // El fajo entero, abierto en abanico (los de más valor, arriba).
    const fan = fanOf(notes).map(({ d, style }) => `<img src="${moneyImage(d)}" alt="" style="transform: ${style}" />`).join('');
    el.innerHTML = `<div class="money-fan">${fan}</div><span>${change ? `↩ ${tr('Cambio', 'Change')} ` : ''}${fmt(amount)}</span>`;
    host.appendChild(el);
    // Que no se salga de la pantalla (la etiqueta del cambio es ancha y las fichas están en el borde).
    const hw = el.offsetWidth / 2 + 8, hh = el.offsetHeight / 2 + 8;
    const keep = (p: { x: number; y: number }) => ({ x: Math.min(innerWidth - hw, Math.max(hw, p.x)), y: Math.min(innerHeight - hh, Math.max(hh, p.y)) });
    // Arco: sube por encima de la recta entre los dos puntos (y se abre hacia el tablero
    // cuando va de una ficha a otra de la misma columna).
    const sideways = Math.abs(a.x - b.x) < 100 ? 150 : 0;
    const mid = keep({ x: (a.x + b.x) / 2 - sideways, y: Math.max(40, Math.min(a.y, b.y) - 70 + (sideways ? 70 : 0)) });
    a = keep(a);
    b = keep(b);
    const anim = el.animate(
      [
        { transform: `translate(${a.x}px, ${a.y}px) translate(-50%, -50%) scale(0.5) rotate(-8deg)`, opacity: 0 },
        { transform: `translate(${a.x}px, ${a.y}px) translate(-50%, -50%) scale(1) rotate(-4deg)`, opacity: 1, offset: 0.12 },
        { transform: `translate(${mid.x}px, ${mid.y}px) translate(-50%, -50%) scale(1.15) rotate(6deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${b.x}px, ${b.y}px) translate(-50%, -50%) scale(0.85) rotate(0deg)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${b.x}px, ${b.y}px) translate(-50%, -50%) scale(0.6) rotate(0deg)`, opacity: 0 },
      ],
      { duration: flightMs(), easing: 'cubic-bezier(0.35, 0, 0.25, 1)' },
    );
    // El fajo sale con un roce de billetes y, al llegar, se oye cómo cae en la ficha.
    sfx.notes(3);
    setTimeout(() => { sfx.notes(2); landed?.(); }, flightMs() * 0.85);
    anim.onfinish = () => el.remove();
    setTimeout(() => el.remove(), flightMs() + 500); // por si la animación no llega a correr
  }

  const p = pickup && state.players[pickup.to];
  return (
    <>
      <div ref={layer} className="money-layer" aria-hidden />
      {pickup && p && (
        <BankPickup key={pickup.key} pickup={pickup} color={p.color} name={p.name}
          bank={() => point(null)} card={() => point(pickup.to)}
          onCollect={(at) => {
            pending.current = null;
            setPickup(null);
            const credit = () => release(pickup.to, pickup.amount);
            if (at) fly(null, pickup.to, pickup.amount, false, at, credit); else credit();
          }} />
      )}
    </>
  );
}

/** Un cobro del Banco por recoger: de quién y cuánto; `manual`, si lo recoge quien mira. */
type Pickup = { key: string; to: number; amount: number; manual: boolean };

/** Si no lo recoges, va solo a tu ficha pasado este rato. */
const PICKUP_MS = 6000;

/**
 * Los billetes del Banco, esperando en el tablero a que los recojan: brillan y se mecen.
 * Los tuyos: tócalos (vuelan a tu ficha) o arrástralos hasta ella (a cualquier parte de la
 * ficha); si los sueltas lejos,
 * vuelven al Banco, y si no haces nada, van solos. Los de un rival: su puntero los coge y
 * se los lleva. `onCollect(at)`: recogidos; `at`, desde dónde vuelan (si aún han de volar).
 */
function BankPickup({ pickup, color, name, bank, card, onCollect }: {
  pickup: Pickup; color: string; name: string;
  bank: () => { x: number; y: number } | null; card: () => { x: number; y: number } | null;
  onCollect: (at: { x: number; y: number } | null) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  // (Algo por debajo del Banco, que está pegado al borde de arriba del tablero: si no, en
  // el móvil los billetes pisaban la barra de arriba.)
  const [home] = useState(() => { const b = bank(); return b && { x: b.x, y: b.y + 34 }; });
  const pos = useRef(home ?? { x: 0, y: 0 });
  const drag = useRef<{ id: number; dx: number; dy: number; moved: boolean; x: number; y: number } | null>(null);
  const done = useRef(false);
  const [held, setHeld] = useState(false);
  const put = (p: { x: number; y: number }, ms = 0) => {
    pos.current = p;
    const node = el.current;
    if (!node) return;
    node.style.transition = ms ? `transform ${ms}ms cubic-bezier(.3,.7,.2,1)` : 'none';
    node.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
  };
  const collect = (at: { x: number; y: number } | null) => { if (!done.current) { done.current = true; onCollect(at); } };
  useEffect(() => {
    if (!home) { collect(null); return; }
    put(home);
    if (pickup.manual) {
      const t = setTimeout(() => collect(pos.current), PICKUP_MS);
      return () => clearTimeout(t);
    }
    // De un rival: su puntero va al Banco, coge los billetes y se los lleva a su ficha.
    const t = setTimeout(() => {
      void ghostCarry(pickup.to, color, name, home, card, (p) => put(p)).then((ok) => collect(ok ? null : pos.current));
    }, 350);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!home) return null;
  // Soltados sobre tu ficha: en cualquier punto de ella (antes solo cerca de la cifra en $), o
  // con los billetes encima aunque el dedo quede algo fuera.
  const onCard = (x: number, y: number) => {
    const box = document.querySelector(`.player-card[data-player="${pickup.to}"]`)?.getBoundingClientRect();
    const inBox = (px: number, py: number) => !!box && px >= box.left - 8 && px <= box.right + 8 && py >= box.top - 8 && py <= box.bottom + 8;
    const c = card();
    return inBox(x, y) || inBox(pos.current.x, pos.current.y) || (!!c && Math.hypot(c.x - pos.current.x, c.y - pos.current.y) < 140);
  };
  const handlers = pickup.manual ? {
    onPointerDown: (e: React.PointerEvent) => {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      sfx.note();
      drag.current = { id: e.pointerId, dx: pos.current.x - e.clientX, dy: pos.current.y - e.clientY, moved: false, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) { d.moved = true; setHeld(true); }
      if (d.moved) put({ x: e.clientX + d.dx, y: e.clientY + d.dy });
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      drag.current = null;
      setHeld(false);
      // Un toque: vuelan solos. Soltados sobre tu ficha: recogidos. Lejos: vuelven al Banco.
      if (!d.moved) collect(pos.current);
      else if (onCard(e.clientX, e.clientY)) collect(null);
      else put(home, 380);
    },
  } : {};
  return (
    <div ref={el} className={`bank-pickup${pickup.manual ? ' manual' : ''}${held ? ' held' : ''}`} {...handlers}
      role={pickup.manual ? 'button' : undefined} aria-label={pickup.manual ? tr('Recoger {price} del Banco', 'Collect {price} from the Bank', { price: fmt(pickup.amount) }) : undefined}>
      <span className="bank-notes">
        {fanOf(breakdown(pickup.amount)).map(({ d, style }, i) => <img key={i} src={moneyImage(d)} alt="" draggable={false} style={{ transform: style }} />)}
      </span>
      <span className="bank-amount">+{fmt(pickup.amount)}</span>
      {pickup.manual && !held && <span className="bank-hint">{tr('Recógelo', 'Collect it')}</span>}
    </div>
  );
}
