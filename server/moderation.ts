// --- Nombres y mensajes: lo mínimo contra quien viene a molestar --------------
// Los nombres salen en la portada («Salas abiertas» y el aviso de sala nueva), así que no se
// admiten insultos fuertes ni los que se hacen pasar por el sistema. El chat no se censura
// (cada sala se modera sola: silenciar y echar), solo se le quitan los enlaces.

/** Minúsculas, sin acentos, sin «leet» (h0t3l → hotel) y sin letras alargadas (puuuta → puta;
 *  las dobles se quedan: «polla» no es «Pola»). */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[0134578@$!|]/g, (c) => ({ '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' })[c] ?? c)
    .replace(/(.)\1{2,}/g, '$1');
}

/** Palabras sueltas (solo si el nombre tiene exactamente esa palabra: «Pepe» no es «pene»).
 *  En los seis idiomas de la web; se escriben ya normalizadas. */
const WORDS = new Set([
  // es
  'puta', 'puto', 'putas', 'putos', 'mierda', 'polla', 'pollas', 'cabron', 'cabrona', 'gilipollas', 'pene', 'verga', 'culo', 'zorra', 'mamon', 'pajero', 'hijoputa', 'malparido', 'pendejo', 'chingada', 'nazi', 'nazis', 'sudaca', 'negrata', 'subnormal', 'retrasado', 'violador', 'pedofilo',
  // en
  'fuck', 'fucker', 'fucking', 'shit', 'cunt', 'whore', 'slut', 'dick', 'cock', 'pussy', 'bitch', 'bastard', 'asshole', 'retard', 'rape', 'rapist', 'porn', 'porno', 'sex', 'kys',
  // fr
  'merde', 'putain', 'salope', 'connard', 'connasse', 'encule', 'chatte', 'pute', 'negre',
  // de
  'scheisse', 'hure', 'fotze', 'wichser', 'arschloch', 'schlampe', 'ficken', 'schwuchtel',
  // it
  'cazzo', 'stronzo', 'puttana', 'vaffanculo', 'frocio', 'merda', 'minchia',
  // pt
  'caralho', 'buceta', 'foda', 'fodase', 'viado', 'cuzao',
].map(norm));

/** Trozos que no pueden aparecer en ningún sitio del nombre (insultos racistas, homófobos y
 *  nazis inequívocos: no forman parte de ninguna palabra normal). */
const PARTS = ['nigger', 'nigga', 'faggot', 'maricon', 'hitler', 'siegheil', 'kukluxklan', 'judensau'].map(norm);

/** Nombres que se harían pasar por avisos de la web: palabras que empiezan así («Admin2»,
 *  «Sistema Hotel»), pero no las que solo lo contienen («Badminton», «Observer»). */
const RESERVED = ['admin', 'moderador', 'moderator', 'sistema', 'system', 'servidor', 'server', 'serveur', 'soporte', 'support', 'staff', 'hotelboardgame'];
/** Estos, solo si el nombre es exactamente eso («Hotelero» sí vale; «Hotel», no). */
const RESERVED_EXACT = ['hotel', 'mod', 'mods', 'ia', 'ai', 'bot', 'anfitrion', 'host', 'oficial', 'official'];

/** Un enlace o algo que lo parece (www.…, http…, algo.com). */
export const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|xyz|ru|cn|tk|me|co|info|biz|link|ly|to|es|de|fr|it|pt|uk|us|tv|app|dev|site|online|top|club|shop|live|fun|pro|cc|su|onion)\b(?:\/\S*)?|discord\.gg\/\S+/gi;

/** Por qué no vale un nombre (null si vale). */
export function badName(name: string): 'reserved' | 'rude' | null {
  if (new RegExp(LINK.source, 'i').test(name)) return 'rude';
  const n = norm(name);
  const words = n.split(/[^a-z]+/).filter(Boolean);
  const joined = words.join('');
  if (RESERVED_EXACT.includes(joined) || [joined, ...words].some((w) => RESERVED.some((r) => w.startsWith(r)))) return 'reserved';
  if (words.some((w) => WORDS.has(w)) || WORDS.has(joined) || PARTS.some((p) => joined.includes(p))) return 'rude';
  return null;
}

/** Los enlaces de un mensaje del chat, cambiados por «🔗✕» (ni se pueden pulsar ni copiar). */
export const unlink = (text: string) => text.replace(LINK, '🔗✕');
