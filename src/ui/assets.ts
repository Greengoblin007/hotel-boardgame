import type { HotelId } from '../game/hotels';

export const BOARD_IMAGE = '/board.webp';

export const cardImage = (h: HotelId, side: 'A' | 'B') => `/sprites/cards/${h}_${side}.png`;
export const logoImage = (h: HotelId) => `/sprites/logos/${h}.webp`;
export const moneyImage = (v: 50 | 100 | 500 | 1000 | 5000) => `/sprites/money/${v}.png`;

export { fmtMoney as fmt } from './i18n';

/**
 * Color de un jugador cuando se usa para escribir sobre fondo claro: algo más oscuro (el
 * amarillo, mucho más), para que se lea.
 */
export const ink = (color: string | undefined) =>
  !color ? undefined : color.toLowerCase() === '#e8b417' ? '#946f00' : `color-mix(in srgb, ${color} 82%, black)`;
/** ¿Es un color claro (necesita letra oscura encima)? */
export const isLight = (color: string | undefined) => color?.toLowerCase() === '#e8b417';
