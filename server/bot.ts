// Jugadores IA del modo online: charlan con frases (en español e inglés) según lo que
// pasa en la partida. La estrategia está en src/game/ai.ts.

import type { HotelId } from '../src/game/hotels';
import { bi, type Params } from '../src/game/i18n';
import type { Action, GameState } from '../src/game/engine';

export { decide } from '../src/game/ai';


const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
/** Una frase al azar, en todos los idiomas (con sus datos, si es plantilla). */
const say = (pairs: [string, string][], params?: Params) => { const [es, en] = pick(pairs); return bi(es, en, params); };

// --- Charla -------------------------------------------------------------------

/** Frase de la IA `me` ante lo que acaba de pasar (o null si se calla), en los dos idiomas. */
export function react(prev: GameState, next: GameState, actor: number, action: Action, me: number): string | null {
  const actorName = next.players[actor].name;
  const notice = next.notice;
  const chance = (p: number) => Math.random() < p;

  if (next.phase.t === 'over' && prev.phase.t !== 'over') {
    return next.phase.winner === me
      ? say([['¡He ganado! 🏆 Buena partida a todos.', 'I won! 🏆 Good game, everyone.'], ['Victoria robótica 🤖🏆. ¡Gracias por jugar!', 'Robot victory 🤖🏆. Thanks for playing!']])
      : say([['¡Enhorabuena! Bien jugado 👏', 'Congratulations! Well played 👏'], ['Me has ganado… la próxima será mía 😤', 'You beat me… next one is mine 😤']]);
  }
  if (next.players[me].out && !prev.players[me].out) {
    return say([['Me arruino… 💸 Ha sido un placer.', "I'm bankrupt… 💸 It's been a pleasure."], ['Sin dinero ni hoteles. Me voy a la chatarrería 🤖💤', 'No money, no hotels. Off to the scrapyard 🤖💤']]);
  }
  if (action.type === 'rollNights' && notice) {
    const owner = prev.phase.t === 'stay' ? prev.phase.owner : -1;
    if (actor === me) return say([['¡Uf, qué caro! 😩', 'Ouch, that was expensive! 😩'], ['Esto me pasa por no mirar por dónde voy…', "That's what I get for not watching where I go…"], ['Apunta otra noche en la cuenta 💸', 'Put another night on my tab 💸']]);
    if (owner === me) return say([['Gracias por la visita, {who} 😄', 'Thanks for staying, {who} 😄'], ['¡Caja! 💰', 'Cha-ching! 💰'], ['Vuelva cuando quiera 🛎️', 'Come back anytime 🛎️']], { who: actorName });
  }
  if (action.type === 'requestBuild' && actor === me && notice) {
    if (notice.tone === 'bad') return say([['Permiso denegado… burócratas 🙄', 'Permit denied… bureaucrats 🙄'], ['Otra vez será 😒', 'Maybe next time 😒']]);
    if (notice.text.startsWith('¡H!')) return say([['¡H! ¡Gratis! 🎉', 'H! Free! 🎉'], ['El ayuntamiento me quiere 😎', 'The town hall loves me 😎']]);
    if (notice.tone === 'warn') return bi('¿El doble? Esto es un atraco 😱', 'Double? This is robbery 😱');
    return chance(0.6) ? say([['¡A construir! 🏗️', "Let's build! 🏗️"], ['Más ladrillos para mi imperio 🧱', 'More bricks for my empire 🧱']]) : null;
  }
  if (action.type === 'requestBuild' && actor !== me && notice?.tone === 'bad' && chance(0.4)) {
    return say([['Jeje, denegado 😏', 'Heh, denied 😏'], ['Mala suerte con el permiso…', 'Bad luck with the permit…']]);
  }
  if (action.type === 'buyLand' && actor === me && chance(0.5)) {
    return say([['Me quedo este terreno 😊', "I'll take this land 😊"], ['Buena inversión, creo 🤔', 'Good investment, I think 🤔'], ['Aquí irá mi próximo hotel', 'My next hotel goes here']]);
  }
  if (action.type === 'buyLand' && actor !== me && notice?.text.startsWith('Compra forzosa') && prev.hotels[(action as { hotel: HotelId }).hotel].owner === me) {
    return bi('¡Eh, ese solar era mío! 😠', 'Hey, that land was mine! 😠');
  }
  if (action.type === 'auction' && actor !== me) return chance(0.5) ? bi('A ver ese hotel… 👀', "Let's see that hotel… 👀") : null;
  return null;
}

/** Emoji con el que reacciona la IA `me` (o null): sobre todo a las estancias caras. */
export function reactEmoji(prev: GameState, next: GameState, actor: number, action: Action, me: number): string | null {
  const chance = (p: number) => Math.random() < p;
  if (next.phase.t === 'over' && prev.phase.t !== 'over') return next.phase.winner === me ? '🎉' : '👏';
  if (action.type === 'rollNights' && prev.phase.t === 'stay') {
    const paid = (next.stats?.stayPaid[actor] ?? 0) - (prev.stats?.stayPaid[actor] ?? 0);
    const big = paid >= 1000;
    if (actor === me) return big ? '😱' : chance(0.3) ? '💸' : null;
    if (prev.phase.owner === me) return chance(big ? 0.8 : 0.4) ? pick(['🎉', '💸']) : null;
    return big && chance(0.5) ? '😂' : null;
  }
  if (action.type === 'requestBuild' && actor === me && next.notice?.tone === 'bad') return chance(0.5) ? '😡' : null;
  return null;
}

/** Respuesta de la IA a un mensaje de chat de otro jugador (o null), en los dos idiomas. */
export function reply(text: string, fromName: string, me: number, G: GameState | null): string | null {
  const t = text.toLowerCase();
  const cash = G?.players[me]?.cash;
  if (/\b(hola|buenas|hey|saludos|hello|hi|bonjour|salut|coucou|hallo|servus|moin|ciao|salve|olá|ola|oi)\b/.test(t)) return say([['¡Hola, {who}! 👋', 'Hi, {who}! 👋'], ['¡Buenas! ¿Listo para perder? 😄', 'Hey! Ready to lose? 😄'], ['Hola hola 🤖', 'Hello hello 🤖']], { who: fromName });
  if (/(cómo|como) (estás|estas|vas|va)|how are you|ça va|ca va|wie geht|come stai|come va|tudo bem|como vai/.test(t)) return say([['¡Engrasado y listo! ⚙️', 'Oiled and ready! ⚙️'], ['Bien, contando billetes 💵', 'Fine, counting banknotes 💵'], ['Mejor cuando me pagas estancias 😏', 'Better when you pay me for stays 😏']]);
  if (/(dinero|pasta|billetes|cuánto tienes|cuanto tienes|money|cash|argent|fric|geld|kohle|soldi|grana|dinheiro|grana)/.test(t) && cash !== undefined) {
    return bi('Tengo {price}… pero no te lo pienso prestar 😜', "I have {price}… but I'm not lending it to you 😜", { price: { m: cash } });
  }
  if (/(bien jugado|gg|buena partida|good game|well played|bien joué|bien joue|bonne partie|gut gespielt|gutes spiel|ben giocato|bella partita|bom jogo|bem jogado)/.test(t)) return say([['¡Igualmente! 🤝', 'You too! 🤝'], ['Gracias, ha estado reñido', 'Thanks, it was close']]);
  if (/(trampa|tramposo|hacker|cheat|triche|tricheur|betrug|schummel|imbroglio|baro|trapaça|trapaca|roubo)/.test(t)) return bi('Yo solo tiro el dado, lo juro 🎲😇', 'I just roll the die, I swear 🎲😇');
  if (/(bot|ia|robot|máquina|maquina|\bai\b)/.test(t)) return say([['Soy una IA, sí, pero con sentimientos 🥲', "I'm an AI, yes, but with feelings 🥲"], ['Bip bup. Digo… ¡hola! 🤖', 'Beep boop. I mean… hi! 🤖']]);
  if (/\?\s*$/.test(t)) return say([['Mmm… buena pregunta 🤔', 'Hmm… good question 🤔'], ['Ni idea, yo solo sé construir hoteles', 'No idea, I only know how to build hotels'], ['Pregúntale al dado 🎲', 'Ask the die 🎲']]);
  if (/(jaja|jeje|xd|haha|lol|mdr|ahah|kkk|rsrs|😂|🤣)/.test(t)) return Math.random() < 0.6 ? say([['😄', '😄'], ['Jajaja', 'Hahaha'], ['🤖😂', '🤖😂']]) : null;
  return Math.random() < 0.35
    ? say([['Ajá 🙂', 'Uh-huh 🙂'], ['Si tú lo dices…', 'If you say so…'], ['Concéntrate en el tablero 😄', 'Focus on the board 😄'], ['¡Venga, que es tu turno pronto!', 'Come on, your turn is soon!']])
    : null;
}
