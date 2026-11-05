// Textos que no caben en su caja (botones, fichas, nombres…): en lugar de cortarse con «…»,
// la letra se encoge lo justo para que quepan, en cualquier idioma y ancho de pantalla.
// Solo si hace falta encoger más de la cuenta (ilegible), se deja el corte con «…» del CSS.

/** Las cajas de una línea que el CSS corta con «…» (text-overflow: ellipsis). */
const FIT = [
  'button.big', 'button.big > .label', '.hotel-btn small',
  '.build-row button.big > span', '.build-row button.big .double-cost',
  '.build-row .build-sum > span', '.build-row .build-sum .double-cost',
  '.player-name b', '.order-roll .order-name', '.topbar > span', '.open-rooms .host',
  '.dice-panel > b', '.bidder', '.victory-table td:first-child', '.history-games .who > span',
  '.lobby-card .row > b', '.leave-who button', '.reach-cost', '.hover-caption span',
  '.auction-seller b', '.auction-bid small',
  // Portada: «+ Añadir jugador» y «+ Añadir IA», en una línea; y el aviso de la música.
  '.add-row button', '.music-hint',
  // Pie: «Reglas · Créditos · … · Privacidad» en una línea.
  '.footer-links',
].join(', ');

/**
 * Renglones con varias piezas (nombre y casilla del panel del turno): encoge el renglón entero
 * mientras alguna pieza no quepa (la última se corta con «…» si ni al mínimo cabe).
 */
const ROWS = ['.action-panel h3'].join(', ');

/** Hasta dónde se encoge: un 62 % de su tamaño, y nunca por debajo de 9 px. */
const MIN_SCALE = 0.62;
const MIN_PX = 9;

const over = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1;
const rowOver = (el: HTMLElement) => over(el) || Array.from(el.children).some((c) => (c as HTMLElement).clientWidth > 0 && over(c as HTMLElement));

function fit(el: HTMLElement, overflows = over) {
  el.style.fontSize = '';
  if (!el.clientWidth || !overflows(el)) return;
  const base = parseFloat(getComputedStyle(el).fontSize);
  const min = Math.max(base * MIN_SCALE, MIN_PX);
  let size = base;
  // Unas pocas vueltas: lo de dentro con tamaño propio no encoge con el resto.
  for (let i = 0; i < 4 && overflows(el) && size > min; i++) {
    const k = Math.min(...[el, ...Array.from(el.children)].map((c) => (c.clientWidth > 0 && c.scrollWidth > c.clientWidth + 1 ? c.clientWidth / c.scrollWidth : 1)));
    size = Math.max(min, Math.floor(size * k * 2) / 2);
    el.style.fontSize = `${size}px`;
  }
}

let queued = false;
function fitAll() {
  queued = false;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(FIT))) fit(el);
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(ROWS))) fit(el, rowOver);
}
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(fitAll); } };

/** Se pone en marcha una vez: vuelve a medir cuando cambia la página o su tamaño. */
export function startAutoFit() {
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  addEventListener('resize', schedule);
  void document.fonts?.ready.then(schedule);
  schedule();
}
