// Detección de clics sobre el terreno de cada hotel, píxel a píxel:
// se usa la transparencia de su parterre y de sus edificios (las cajas se solapan).

import { LAYOUT, SPACES, type Box } from '../game/board';
import { HOTEL_IDS, type HotelId } from '../game/hotels';

interface Mask { box: Box; w: number; h: number; alpha: Uint8ClampedArray }

const MASK_SCALE = 0.25; // resolución de las máscaras respecto a la imagen
const masks = new Map<string, Mask>();
let loading: Promise<void> | null = null;

function loadMask(box: Box): Promise<void> {
  if (!box.img || masks.has(box.img)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, Math.round(img.naturalWidth * MASK_SCALE));
      const h = Math.max(1, Math.round(img.naturalHeight * MASK_SCALE));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const alpha = new Uint8ClampedArray(w * h);
      for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
      masks.set(box.img!, { box, w, h, alpha });
      resolve();
    };
    img.onerror = () => resolve();
    img.src = box.img!;
  });
}

export function preloadHotelMasks(): Promise<void> {
  loading ??= Promise.all(
    HOTEL_IDS.flatMap((h) => [LAYOUT.hotels[h].facilities, ...LAYOUT.hotels[h].buildings].map(loadMask)),
  ).then(() => undefined);
  return loading;
}

function inside(box: Box, x: number, y: number): boolean {
  if (x < box.x || y < box.y || x > box.x + box.w) return false;
  if (!box.img) return y <= box.y + box.w; // relleno provisional: cuadrado
  const m = masks.get(box.img);
  if (!m) return false;
  const u = Math.floor(((x - box.x) / box.w) * m.w);
  const v = Math.floor(((y - box.y) / box.w) * m.w);
  if (u < 0 || v < 0 || u >= m.w || v >= m.h) return false;
  return m.alpha[v * m.w + u] > 40;
}

/** Hotel bajo el punto (px del tablero). `built[h]` = edificios visibles. */
export function hotelAt(x: number, y: number, built: Record<HotelId, number>): HotelId | null {
  // De arriba abajo: primero los edificios, luego los parterres.
  for (const h of [...HOTEL_IDS].reverse()) {
    if (LAYOUT.hotels[h].buildings.slice(0, built[h]).some((b) => inside(b, x, y))) return h;
  }
  for (const h of [...HOTEL_IDS].reverse()) {
    if (inside(LAYOUT.hotels[h].facilities, x, y)) return h;
  }
  // Respaldo: el parterre no cubre toda la parcela. Fuera del circuito, vale el hotel
  // cuya caja contiene el punto (el de centro más cercano si hay varias).
  if (SPACES.some((s) => Math.hypot(s.x - x, s.y - y) < 60)) return null;
  let best: HotelId | null = null;
  let bestDist = Infinity;
  for (const h of HOTEL_IDS) {
    const f = LAYOUT.hotels[h].facilities;
    const m = f.img ? masks.get(f.img) : undefined;
    const fh = m ? (m.h / m.w) * f.w : f.w;
    if (x < f.x || x > f.x + f.w || y < f.y || y > f.y + fh) continue;
    const d = Math.hypot(f.x + f.w / 2 - x, f.y + fh / 2 - y);
    if (d < bestDist) { bestDist = d; best = h; }
  }
  return best;
}
