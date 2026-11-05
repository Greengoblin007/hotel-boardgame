// Imagen del resultado (podio, datos destacados y gráfica) para compartir por WhatsApp, etc.

import type { GameState } from '../game/engine';
import { HOTELS } from '../game/hotels';
import { bestHotel, netWorth } from '../game/stats';
import { fmt, logoImage } from './assets';
import { tr } from './i18n';

const W = 1080, H = 1080;

const loadImg = (src: string) => new Promise<HTMLImageElement | null>((ok) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => ok(null);
  i.src = src;
});

/** Orden final: el ganador y luego los arruinados del último al primero. */
export function ranking(G: GameState): number[] {
  if (G.phase.t !== 'over') return G.players.map((p) => p.id);
  const out = [...(G.stats?.outOrder ?? [])].reverse();
  const rest = G.players.map((p) => p.id).filter((id) => id !== (G.phase as { winner: number }).winner && !out.includes(id));
  return [G.phase.winner, ...rest, ...out];
}

export async function resultImage(G: GameState): Promise<Blob | null> {
  if (G.phase.t !== 'over') return null;
  await Promise.all([document.fonts.load('80px Bungee'), document.fonts.load('800 30px Nunito')]).catch(() => {});
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  // Fondo nocturno con brillo dorado.
  const bg = g.createRadialGradient(W / 2, 330, 60, W / 2, 500, 900);
  bg.addColorStop(0, '#3a2170'); bg.addColorStop(1, '#0b0618');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 140; i++) {
    g.fillStyle = [...G.players.map((p) => p.color), '#ffd23f', '#ffffff'][i % (G.players.length + 2)];
    g.globalAlpha = 0.55;
    g.save();
    g.translate(Math.random() * W, Math.random() * H * 0.45);
    g.rotate(Math.random() * Math.PI);
    g.fillRect(-7, -3, 14, 6);
    g.restore();
  }
  g.globalAlpha = 1;

  const center = (text: string, y: number, font: string, color: string) => { g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.fillText(text, W / 2, y); };
  // Título en letras doradas.
  const gold = g.createLinearGradient(0, 60, 0, 170);
  gold.addColorStop(0, '#fff3a0'); gold.addColorStop(0.5, '#ffc42e'); gold.addColorStop(1, '#e08a00');
  g.font = '130px Bungee, Impact, sans-serif'; g.textAlign = 'center';
  g.fillStyle = '#7a3f00'; g.fillText('HOTEL', W / 2, 178);
  g.fillStyle = gold; g.fillText('HOTEL', W / 2, 170);

  const win = G.players[G.phase.winner];
  center('🏆', 290, '90px serif', '#fff');
  center(tr('¡{who} gana!', '{who} wins!', { who: win.name }), 380, '800 64px Nunito, sans-serif', win.color);
  center(`${tr('Patrimonio final', 'Final net worth')} ${fmt(netWorth(G, win.id))} · ${G.turn} ${tr('turnos', 'turns')}`, 428, '700 30px Nunito, sans-serif', '#e9ddff');

  // Podio.
  const order = ranking(G);
  const medals = ['🥇', '🥈', '🥉', tr('4º', '4th')];
  order.forEach((id, k) => {
    const p = G.players[id];
    const y = 500 + k * 64;
    g.fillStyle = k === 0 ? '#ffffff22' : '#ffffff10';
    g.beginPath(); g.roundRect(160, y - 42, W - 320, 56, 14); g.fill();
    g.font = '36px serif'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(medals[k], 180, y);
    g.fillStyle = p.color; g.beginPath(); g.arc(262, y - 13, 12, 0, Math.PI * 2); g.fill();
    g.font = '800 34px Nunito, sans-serif'; g.fillStyle = '#fff'; g.fillText(p.name + (p.bot ? ' 🤖' : ''), 288, y);
    g.textAlign = 'right'; g.font = '700 30px Nunito, sans-serif'; g.fillStyle = p.out ? '#b9a9d9' : '#ffe27a';
    g.fillText(p.out ? tr('en bancarrota', 'bankrupt') : fmt(netWorth(G, id)), W - 180, y);
  });

  // Datos destacados.
  let y = 500 + order.length * 64 + 40;
  const best = bestHotel(G);
  if (best) {
    const logo = await loadImg(logoImage(best.hotel));
    if (logo) { const h = 54, w = (logo.width / logo.height) * h; g.drawImage(logo, W / 2 - w / 2, y - 6, w, h); y += 70; }
    center(`${tr('Hotel más rentable', 'Most profitable hotel')}: ${HOTELS[best.hotel].name} (${fmt(best.income)})`, y + 10, '700 30px Nunito, sans-serif', '#fff');
    y += 50;
  }
  const big = G.stats?.biggestStay;
  if (big) {
    center(tr('💸 Estancia más cara: {who} pagó {price} a {who2}', '💸 Priciest stay: {who} paid {price} to {who2}', { who: G.players[big.payer].name, price: fmt(big.amount), who2: G.players[big.owner].name }), y + 10, '700 28px Nunito, sans-serif', '#fff');
    y += 50;
  }

  // Mini gráfica del patrimonio.
  const s = G.stats?.worth;
  if (s && s.length > 1) {
    const top = Math.max(y + 10, 860), bottom = H - 60, left = 120, right = W - 120;
    const max = Math.max(1, ...s.flat());
    G.players.forEach((p, k) => {
      g.strokeStyle = p.color; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath();
      s.forEach((row, i) => {
        const px = left + (i / (s.length - 1)) * (right - left);
        const py = bottom - ((row[k] ?? 0) / max) * (bottom - top);
        if (i) g.lineTo(px, py); else g.moveTo(px, py);
      });
      g.stroke();
    });
  }
  if (!/^(localhost|127\.|\[::1\])/.test(location.host)) center(location.host, H - 18, '700 22px Nunito, sans-serif', '#ffffff66');

  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

/** Comparte la imagen (móvil) o la descarga (ordenador). */
export async function shareResult(G: GameState): Promise<'shared' | 'downloaded' | 'failed'> {
  const blob = await resultImage(G);
  if (!blob) return 'failed';
  const file = new File([blob], tr('hotel-resultado.png', 'hotel-result.png'), { type: 'image/png' });
  const win = G.phase.t === 'over' ? G.players[G.phase.winner].name : '';
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Hotel', text: tr('¡{who} gana la partida de Hotel! 🏆', '{who} wins the game of Hotel! 🏆', { who: win }) }); return 'shared'; } catch { /* cancelado */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return 'downloaded';
}
