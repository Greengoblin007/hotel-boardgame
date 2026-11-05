import { useEffect, useState } from 'react';
import { SPACES } from '../game/board';
import type { GameState } from '../game/engine';
import { tr } from './i18n';

// Primera partida guiada: un consejo la primera vez que aparece cada situación.
// Lo visto se recuerda en este navegador; «No mostrar más» los apaga todos.

const SEEN_KEY = 'hotel.tips';
const OFF_KEY = 'hotel.tips.off';

const TIPS: Record<string, [string, string]> = {
  order: [
    'Antes de empezar, todos tiran el dado: empieza quien saque más (los empatados repiten).',
    'Before the game, everyone rolls the die: the highest roll goes first (ties roll again).',
  ],
  roll: [
    'Tira el dado para avanzar. En el tablero ves qué número hay que sacar para caer en cada casilla; las rojas son entradas de rivales, con lo que te podría costar.',
    'Roll the die to move. The board shows which number lands you on each space; red ones are rival entrances, with what they could cost you.',
  ],
  buy: [
    'Casilla de compra: puedes comprar el terreno de un hotel que linde con ella. Si es de otro y aún no tiene edificios, se lo compras a la fuerza por la mitad.',
    "Buy space: you can buy the land of a hotel next to it. If it's someone else's and has no buildings yet, you force-buy it for half price.",
  ],
  build: [
    'Permiso de obra: elige qué edificios quieres levantar en uno de tus hoteles y tira el dado de permisos. Verde = concedido, rojo = denegado, H = gratis, 2 = pagas el doble.',
    'Building permit: choose which buildings to put up at one of your hotels and roll the permit die. Green = granted, red = denied, H = free, 2 = double price.',
  ],
  freeBuild: [
    '¡Edificio gratis! Elige uno de tus hoteles y se construye la siguiente fase sin pagar nada.',
    'Free building! Choose one of your hotels and its next phase is built for free.',
  ],
  freeEntrance: [
    '¡Entrada gratis! Ponla junto a un hotel tuyo que ya tenga edificio: quien caiga delante pagará la estancia.',
    'Free entrance! Place it next to one of your hotels that has a building: whoever lands in front of it pays for the stay.',
  ],
  townHall: [
    'Has pasado por el Ayuntamiento: puedes comprar entradas para tus hoteles con edificio. Elige el hotel y luego su hueco amarillo en el tablero.',
    'You passed the Town Hall: you can buy entrances for your hotels with buildings. Choose the hotel and then its yellow slot on the board.',
  ],
  stay: [
    'Has caído delante de la entrada de un rival: tira el dado para saber cuántas noches pagas (noches × precio por noche).',
    "You landed in front of a rival's entrance: roll the die to see how many nights you pay (nights × nightly rate).",
  ],
  debt: [
    'No te llega el dinero: tienes que subastar uno de tus hoteles para pagar la deuda.',
    "You don't have enough money: you must auction one of your hotels to pay the debt.",
  ],
  auction: [
    'Subasta: cada jugador puja por turnos o pasa. Si se acaba el tiempo, pasas. Si nadie puja, el hotel se derriba.',
    'Auction: players take turns to bid or pass. If time runs out, you pass. If nobody bids, the hotel is demolished.',
  ],
};

/** Qué consejo toca para este estado (o null). */
function tipFor(G: GameState): string | null {
  const p = G.phase;
  if (p.t === 'action') {
    if (p.done) return null;
    const kind = SPACES[G.players[G.current].pos].kind;
    return kind in TIPS ? kind : null;
  }
  return p.t in TIPS ? p.t : null;
}

// (Si lo guardado no es del mismo tipo que el valor por defecto, se usa este: un dato corrupto no tumba la partida.)
const read = <T,>(k: string, d: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? 'null');
    return v === null || Array.isArray(v) !== Array.isArray(d) || typeof v !== typeof d ? d : v;
  } catch { return d; }
};
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };

const RESET_EVENT = 'hotel:tips-reset';

export function resetTips() {
  write(SEEN_KEY, []);
  write(OFF_KEY, false);
  // Avisa al consejo que ya está en pantalla (si no, no se enteraba hasta recargar).
  window.dispatchEvent(new Event(RESET_EVENT));
}

export function Tip({ state, active }: { state: GameState; active: boolean }) {
  const [seen, setSeen] = useState<string[]>(() => read(SEEN_KEY, []));
  const [off, setOff] = useState<boolean>(() => read(OFF_KEY, false));
  const key = active ? tipFor(state) : null;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const reset = () => { setSeen([]); setOff(false); };
    window.addEventListener(RESET_EVENT, reset);
    return () => window.removeEventListener(RESET_EVENT, reset);
  }, []);
  // Al reactivarlos en mitad de la partida, sale ya el de la situación actual.
  useEffect(() => { if (key && !off && !seen.includes(key) && !shown) setShown(key); }, [off, seen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Se muestra al aparecer la situación y se queda hasta cerrarlo (aunque cambie la fase).
  useEffect(() => { if (key && !off && !seen.includes(key) && !shown) setShown(key); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown || off) return null;
  // Se parte de lo guardado (no de lo que había al montar), para no deshacer un «volver a ver».
  const close = () => { const s = [...new Set([...read<string[]>(SEEN_KEY, []), shown])]; setSeen(s); write(SEEN_KEY, s); setShown(null); };
  return (
    <div className="tip" role="note">
      <span className="tip-icon">💡</span>
      <p>{tr(...TIPS[shown])}</p>
      <div className="tip-actions">
        <button className="big" onClick={close}>{tr('Entendido', 'Got it')}</button>
        <button onClick={() => { setOff(true); write(OFF_KEY, true); close(); }}>{tr('No mostrar más consejos', "Don't show more tips")}</button>
      </div>
    </div>
  );
}
