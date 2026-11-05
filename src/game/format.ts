/**
 * Cantidad de dinero en dólares ($1.800), con punto de millares siempre (también en 4 cifras: 5.000),
 * para que todas las cifras del juego se lean igual. El formato español estándar
 * no agrupa las de cuatro cifras, por eso no se usa toLocaleString.
 */
export function money(n: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + '$' + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
