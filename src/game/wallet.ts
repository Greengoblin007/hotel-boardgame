// Billetes de cada jugador. La banca tiene billetes ilimitados y hace de cambista.

export const DENOMS = [5000, 1000, 500, 100, 50] as const;
export type Denom = (typeof DENOMS)[number];
export type Notes = Record<Denom, number>;

/** Reparto inicial de la edición de MB: 1×5000, 5×1000, 3×500, 4×100, 2×50 = 12.000. */
export const STARTING_NOTES: Notes = { 5000: 1, 1000: 5, 500: 3, 100: 4, 50: 2 };

export const emptyNotes = (): Notes => ({ 5000: 0, 1000: 0, 500: 0, 100: 0, 50: 0 });
export const total = (n: Notes) => DENOMS.reduce((s, d) => s + d * n[d], 0);
export const count = (n: Notes) => DENOMS.reduce((s, d) => s + n[d], 0);

export function add(a: Notes, b: Notes): Notes {
  const r = emptyNotes();
  for (const d of DENOMS) r[d] = a[d] + b[d];
  return r;
}

export function sub(a: Notes, b: Notes): Notes {
  const r = emptyNotes();
  for (const d of DENOMS) {
    r[d] = a[d] - b[d];
    if (r[d] < 0) throw new Error('Billetes insuficientes');
  }
  return r;
}

/** Lo que da la banca: de mayor a menor. */
export function breakdown(amount: number): Notes {
  const r = emptyNotes();
  let rest = amount;
  for (const d of DENOMS) {
    r[d] = Math.floor(rest / d);
    rest -= r[d] * d;
  }
  if (rest) throw new Error(`Cantidad no múltiplo de 50: ${amount}`);
  return r;
}

/**
 * Billetes de `wallet` que suman al menos `amount`, pasándose lo mínimo
 * (y, a igualdad, con menos billetes). Si no llega, entrega todo.
 */
export function choosePayment(wallet: Notes, amount: number): Notes {
  if (total(wallet) <= amount) return { ...wallet };
  const U = 50;
  const target = amount / U;
  const max = total(wallet) / U;
  // Por capas (una por tipo de billete): best[s] = composición con menos billetes que suma s.
  let best: (number[] | null)[] = new Array(max + 1).fill(null);
  best[0] = DENOMS.map(() => 0);
  DENOMS.forEach((d, k) => {
    const v = d / U;
    const next: (number[] | null)[] = new Array(max + 1).fill(null);
    for (let s = 0; s <= max; s++) {
      const prev = best[s];
      if (!prev) continue;
      const used = prev.reduce((a, b) => a + b, 0);
      for (let c = 0; c <= wallet[d] && s + c * v <= max; c++) {
        const cur = next[s + c * v];
        if (!cur || used + c < cur.reduce((a, b) => a + b, 0)) {
          const cand = prev.slice();
          cand[k] = c;
          next[s + c * v] = cand;
        }
      }
    }
    best = next;
  });
  for (let s = target; s <= max; s++) {
    const b = best[s];
    if (b) {
      const r = emptyNotes();
      DENOMS.forEach((d, k) => (r[d] = b[k]));
      return r;
    }
  }
  return { ...wallet };
}

/** Billetes de `wallet` que suman exactamente `amount`, o null. */
export function exact(wallet: Notes, amount: number): Notes | null {
  const p = choosePayment(wallet, amount);
  return total(p) === amount ? p : null;
}
