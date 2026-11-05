/** El sistema pide menos animaciones (accesibilidad): sin vuelos de billetes ni de emojis. */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Agua del tablero quieta: con menos animaciones o en móviles y tabletas (el río y las olas
 *  moviéndose sin parar calentaban el móvil). Va a la par que el @media de index.css. */
export const calmWater = () => reducedMotion() || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
