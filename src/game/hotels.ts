// Datos de las 8 escrituras (edición MB 1986), sacados de las tarjetas.
// Cara B: precio del terreno, entrada, edificios en orden y zona recreativa.
// Cara A: precio por noche según el último edificio construido.

export type HotelId =
  | 'boomerang'
  | 'fujiyama'
  | 'etoile'
  | 'president'
  | 'royal'
  | 'waikiki'
  | 'tajmahal'
  | 'safari';

export interface HotelDef {
  id: HotelId;
  name: string;
  color: string;
  land: number;
  entrance: number;
  /** Coste de cada edificio en orden: [principal, ampliación 1, ...]. */
  buildings: number[];
  /** Precio por noche con 1, 2, ... edificios construidos. */
  nightly: number[];
  /** Estrellas con 1, 2, ... edificios construidos. */
  stars: number[];
  facilities: number;
  facilitiesNightly: number;
  facilitiesStars: number;
}

export const HOTELS: Record<HotelId, HotelDef> = {
  boomerang: {
    id: 'boomerang', name: 'Boomerang', color: '#e0703a',
    land: 500, entrance: 100,
    buildings: [1800], nightly: [400], stars: [1],
    facilities: 250, facilitiesNightly: 600, facilitiesStars: 2,
  },
  fujiyama: {
    id: 'fujiyama', name: 'Fujiyama', color: '#e3a6a0',
    land: 1000, entrance: 100,
    buildings: [2200, 1400, 1400], nightly: [100, 100, 200], stars: [1, 1, 2],
    facilities: 500, facilitiesNightly: 400, facilitiesStars: 3,
  },
  tajmahal: {
    id: 'tajmahal', name: 'Taj Mahal', color: '#b0654e',
    land: 1500, entrance: 100,
    buildings: [2400, 1000, 500], nightly: [100, 100, 200], stars: [1, 1, 2],
    facilities: 1000, facilitiesNightly: 300, facilitiesStars: 3,
  },
  safari: {
    id: 'safari', name: 'Safari', color: '#c9b37a',
    land: 2000, entrance: 150,
    buildings: [2600, 1200, 1200], nightly: [100, 100, 250], stars: [1, 1, 2],
    facilities: 2000, facilitiesNightly: 500, facilitiesStars: 3,
  },
  royal: {
    id: 'royal', name: 'Royal', color: '#3f5a9e',
    land: 2500, entrance: 200,
    buildings: [3600, 2600, 1800, 1800], nightly: [150, 300, 300, 450], stars: [1, 2, 2, 3],
    // La tarjeta trae una errata (1100 en 1 noche); la tabla es de 600 por noche.
    facilities: 3000, facilitiesNightly: 600, facilitiesStars: 4,
  },
  waikiki: {
    id: 'waikiki', name: 'Waikiki', color: '#e9c34a',
    land: 2500, entrance: 200,
    buildings: [3500, 2500, 2500, 1750, 1750], nightly: [200, 350, 500, 500, 650], stars: [1, 2, 3, 3, 4],
    facilities: 2500, facilitiesNightly: 1000, facilitiesStars: 5,
  },
  etoile: {
    id: 'etoile', name: "L'Etoile", color: '#7c5aa6',
    land: 3000, entrance: 250,
    buildings: [3300, 2200, 1800, 1800, 1800], nightly: [150, 300, 300, 300, 450], stars: [1, 2, 2, 2, 3],
    facilities: 4000, facilitiesNightly: 750, facilitiesStars: 4,
  },
  president: {
    id: 'president', name: 'President', color: '#7a8796',
    land: 3500, entrance: 250,
    buildings: [5000, 3000, 2250, 1750], nightly: [200, 400, 600, 800], stars: [1, 2, 3, 4],
    facilities: 5000, facilitiesNightly: 1100, facilitiesStars: 5,
  },
};

export const HOTEL_IDS = Object.keys(HOTELS) as HotelId[];

export const STARTING_CASH = 12_000;
export const BANK_BONUS = 2_000;
