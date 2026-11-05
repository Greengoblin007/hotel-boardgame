import { describe, expect, it } from 'vitest';
import { candidateActions } from './candidates';
import { actorToMove, apply, newGame, type Action, type GameState } from './engine';
import { HOTEL_IDS } from './hotels';
import { DENOMS, total } from './wallet';

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkInvariants(G: GameState) {
  for (const p of G.players) {
    expect(p.cash).toBeGreaterThanOrEqual(0);
    expect(p.cash).toBe(total(p.notes));
    for (const d of DENOMS) expect(p.notes[d]).toBeGreaterThanOrEqual(0);
    if (!p.out) {
      for (const q of G.players) {
        if (q !== p && !q.out && q.pos !== 0) expect(q.pos).not.toBe(p.pos);
      }
    }
  }
  for (const h of HOTEL_IDS) {
    const s = G.hotels[h];
    if (s.owner !== null) expect(G.players[s.owner].out).toBe(false);
    if (s.owner === null) expect(s.built).toBe(0);
  }
  G.entrances.forEach((e) => {
    if (e) expect(G.hotels[e].built).toBeGreaterThan(0);
  });
}

describe('partidas aleatorias', () => {
  it('nunca se bloquean ni rompen invariantes', () => {
    let finished = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const rng = mulberry32(seed);
      let G = newGame(['A', 'B', 'C', 'D'].slice(0, 2 + (seed % 3)));
      for (let step = 0; step < 4000 && G.phase.t !== 'over'; step++) {
        const options = candidateActions(G);
        expect(options.length, `semilla ${seed}, fase ${G.phase.t}`).toBeGreaterThan(0);
        // Preferir acciones que hacen avanzar la partida (construir, comprar).
        const weighted = options.flatMap((a): Action[] => (a.type === 'endTurn' || a.type === 'skip' || a.type === 'pass' ? [a] : [a, a, a]));
        const a = weighted[Math.floor(rng() * weighted.length)];
        const r = apply(G, actorToMove(G)!, a, rng);
        expect(r.ok).toBe(true);
        if (r.ok) G = r.state;
        checkInvariants(G);
      }
      if (G.phase.t === 'over') finished++;
    }
    expect(finished).toBeGreaterThan(0);
  });
});

describe('la IA paga a mano', () => {
  it('sus pagos con billetes elegidos siempre valen y la fase de pago no la atasca', async () => {
    const { decide } = await import('./ai');
    let pays = 0, withNotes = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const rng = mulberry32(seed);
      let G = newGame(['A', 'B', 'C'], { bots: [0, 1, 2] });
      for (let step = 0; step < 3000 && G.phase.t !== 'over'; step++) {
        const actor = actorToMove(G)!;
        const a = decide(G, actor);
        if (a.type === 'pay') pays++;
        if ('notes' in a && a.notes) withNotes++;
        const r = apply(G, actor, a, rng);
        if (!r.ok) throw new Error(`semilla ${seed}, jugada ${a.type}: ${r.error}`);
        G = r.state;
        checkInvariants(G);
      }
    }
    expect(pays).toBeGreaterThan(0);
    expect(withNotes).toBeGreaterThan(pays);
  });
});
