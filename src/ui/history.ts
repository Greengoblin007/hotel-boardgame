// Historial de partidas terminadas, guardado en este navegador (localStorage).

import type { GameState } from '../game/engine';
import { HOTELS } from '../game/hotels';
import { netWorth } from '../game/stats';

export interface GamePlayerRecord {
  name: string;
  color: string;
  bot: boolean;
  won: boolean;
  worth: number;
  stayEarned: number;
  stayPaid: number;
  bankBonus: number;
}

export interface GameRecord {
  id: string;
  at: number;
  mode: 'local' | 'online';
  turns: number;
  players: GamePlayerRecord[];
  biggestStay: { payer: string; owner: string; hotel: string; amount: number; nights: number } | null;
}

const KEY = 'hotel.history';
const MAX = 100;

export function loadHistory(): GameRecord[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // Lo guardado puede estar corrupto: se quedan solo las partidas con la forma esperada.
    if (!Array.isArray(list)) return [];
    return list.filter((g): g is GameRecord => !!g && typeof g === 'object' && typeof g.id === 'string' && typeof g.at === 'number'
      && Array.isArray(g.players) && g.players.every((p: unknown) => !!p && typeof p === 'object' && typeof (p as GamePlayerRecord).name === 'string'));
  } catch { return []; }
}

export function clearHistory() {
  try { localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
}

/** Apunta la partida terminada (una sola vez por partida). */
export function recordGame(G: GameState, mode: 'local' | 'online') {
  try { record(G, mode); } catch { /* el historial nunca tumba la partida */ }
}

function record(G: GameState, mode: 'local' | 'online') {
  if (G.phase.t !== 'over' || !G.id) return;
  const list = loadHistory();
  if (list.some((g) => g.id === G.id)) return;
  const winner = G.phase.winner;
  const st = G.stats;
  const big = st?.biggestStay;
  const rec: GameRecord = {
    id: G.id,
    at: Date.now(),
    mode,
    turns: G.turn,
    players: G.players.map((p) => ({
      name: p.name, color: p.color, bot: !!p.bot, won: p.id === winner, worth: netWorth(G, p.id),
      stayEarned: st?.stayEarned[p.id] ?? 0, stayPaid: st?.stayPaid[p.id] ?? 0, bankBonus: st?.bankBonus[p.id] ?? 0,
    })),
    biggestStay: big
      ? { payer: G.players[big.payer].name, owner: G.players[big.owner].name, hotel: HOTELS[big.hotel].name, amount: big.amount, nights: big.nights }
      : null,
  };
  try { localStorage.setItem(KEY, JSON.stringify([rec, ...list].slice(0, MAX))); } catch { /* sin almacenamiento */ }
}

export interface PlayerTotals {
  name: string;
  color: string;
  bot: boolean;
  games: number;
  wins: number;
  earned: number;
  bestWorth: number;
}

/** Totales por jugador (por nombre, sin distinguir mayúsculas). */
export function totals(list: GameRecord[]): PlayerTotals[] {
  const by = new Map<string, PlayerTotals>();
  for (const g of list) {
    for (const p of g.players) {
      const k = `${p.bot ? 'ia:' : ''}${p.name.trim().toLowerCase()}`;
      const t = by.get(k) ?? { name: p.name, color: p.color, bot: p.bot, games: 0, wins: 0, earned: 0, bestWorth: 0 };
      t.games++;
      if (p.won) t.wins++;
      t.earned += p.stayEarned;
      t.bestWorth = Math.max(t.bestWorth, p.worth);
      by.set(k, t);
    }
  }
  return [...by.values()].sort((a, b) => b.wins - a.wins || b.wins / b.games - a.wins / a.games || b.games - a.games);
}
