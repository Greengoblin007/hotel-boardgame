import { describe, expect, it } from 'vitest';
import { actorToMove, apply, newGame } from '../src/game/engine';
import { decide } from './bot';

describe('IA', () => {
  it('juega partidas completas solo con jugadas válidas', () => {
    let finished = 0;
    let longest = 0;
    for (let g = 0; g < 200; g++) {
      const n = 2 + (g % 3);
      const levels = ['easy', 'normal', 'hard'] as const;
      let G = newGame(['A', 'B', 'C', 'D'].slice(0, n), {
        bots: [0, 1, 2, 3].slice(0, n),
        levels: Object.fromEntries([0, 1, 2, 3].map((i) => [i, levels[(g + i) % 3]])),
      });
      let steps = 0;
      while (G.phase.t !== 'over' && steps < 20000) {
        const actor = actorToMove(G)!;
        const a = decide(G, actor);
        const r = apply(G, actor, a, Math.random);
        expect(r.ok, `${a.type}: ${r.ok ? '' : r.error}`).toBe(true);
        if (r.ok) G = r.state;
        steps++;
      }
      if (G.phase.t === 'over') finished++;
      longest = Math.max(longest, steps);
    }
    // Casi todas deben terminar (una IA prudente puede alargar alguna).
    expect(finished).toBeGreaterThan(180);
    expect(longest).toBeGreaterThan(0);
  });
});
