// Servidor online: salas con código, estado autoritativo y difusión por WebSocket.
// También sirve la app compilada (dist/), así que basta con abrir http://host:3000.
//   npm run build && npm run server

import { randomInt } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { animationMs } from '../src/game/anim';
import { BOT_THINK_JITTER_MS, BOT_THINK_MS } from '../src/ui/timing';
import { bi, isLang } from '../src/game/i18n';
import { AI_LEVELS, levelOf, type AiLevel } from '../src/game/ai';
import { MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, actorToMove, freeColor, apply, newGame, type Action, type GameState } from '../src/game/engine';
import { decide, react, reactEmoji, reply } from './bot';
import { STATS_EVENTS, STATS_MODES, createStats, type StatsEvent, type StatsMode } from './stats';
import { clashesWithBot, randomBotName } from '../src/game/botNames';
import { badName, unlink } from './moderation';
import { CHAT_MAX_LEN, REACTIONS, TURN_MS, TURN_STRIKES, WS_PATH, type ChatMsg, type ClientMsg, type LobbyInfo, type OpenRoom, type RTCIceServerInfo, type ServerMsg } from '../src/net/protocol';

const PORT = Number(process.env.PORT ?? 3000);
/** Lo que se espera a un jugador desconectado antes de que la IA juegue por él. */
const AWAY_MS = Number(process.env.HOTEL_AWAY_MS ?? 45_000);
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

// --- Límites (el servidor está expuesto a internet a través del túnel) -------
/** Tamaño máximo de un mensaje (los normales ocupan menos de 2 KB). */
const MAX_MSG_BYTES = 32 * 1024;
/** Conexiones simultáneas y salas abiertas como mucho. */
const MAX_CONNECTIONS = 400;
const MAX_ROOMS = 300;
/** Salas que puede crear una misma dirección IP por hora. */
const ROOMS_PER_IP_PER_HOUR = 20;
/** Salas de espera abiertas a la vez por una misma IP (para no llenar el servidor de salas vacías). */
const LOBBIES_PER_IP = 3;
/** Sala de espera sin ninguna persona conectada: se cierra pasado este tiempo. */
const LOBBY_EMPTY_MS = Number(process.env.HOTEL_LOBBY_EMPTY_MS ?? 30 * 60_000);
/** Sala de espera sin nadie conectado: deja de anunciarse en la portada pasado este tiempo
 *  (sigue abierta hasta LOBBY_EMPTY_MS por si vuelve quien la creó; este rato cubre recargar). */
const LOBBY_LISTED_MS = 2 * 60_000;
/** Mensajes por segundo de una conexión (ráfaga y ritmo sostenido); si se pasa, se corta. */
const MSG_BURST = 40;
const MSG_PER_SEC = 15;
/** Intentos fallidos de unirse a una sala antes de cortar (adivinar códigos). */
const MAX_BAD_JOINS = 15;
/** Conexiones simultáneas de una misma IP (una familia con varios móviles cabe de sobra). */
const CONNECTIONS_PER_IP = 24;
/** Intentos fallidos de unirse (de una misma IP, sumando todas sus conexiones) cada 10 minutos. */
const BAD_JOINS_PER_IP = 40;
/** Partidas empezadas sin ningún jugador conectado: se borran pasado este tiempo sin jugarse. */
const ABANDONED_MS = 3 * 3600_000;
/** Mensajes de chat: uno cada tanto como mucho. */
const CHAT_GAP_MS = 400;

interface Seat {
  name: string; token: string; socket: WebSocket | null; voice: boolean; bot?: boolean;
  /** En el chat de voz solo escuchando (sin micrófono). */
  listen?: boolean;
  /** Color de su ficha (índice de PLAYER_COLORS). Las salas guardadas de antes no lo tienen: el de su puesto. */
  color?: number;
  /** Carácter de la IA (solo asientos IA). */
  ai?: AiLevel;
  /** Desconectado durante la partida más de AWAY_MS: la IA juega en su lugar hasta que vuelva. */
  away?: boolean;
  awayTimer?: ReturnType<typeof setTimeout> | null;
  /** Jugadas seguidas que la IA ha tenido que hacer por él porque no movía (TURN_MS). */
  strikes?: number;
  /** Última reacción y último mensaje de chat (para no inundar la sala). */
  reactedAt?: number;
  chattedAt?: number;
}
interface Room {
  code: string; seats: Seat[]; state: GameState | null; touched: number;
  /** Cuándo se creó (lo que lleva esperando, en la lista de salas abiertas). */
  created: number;
  /** Chat de la sala: solo en memoria, nunca se guarda; se borra con la sala. */
  chat: ChatMsg[];
  /** No sale en la lista de salas abiertas. */
  private?: boolean;
  /** Máximo de jugadores elegido por el anfitrión (si no, MAX_PLAYERS). */
  max?: number;
  /** IP de quien la creó (solo en memoria, nunca se guarda): para el límite de salas por IP. */
  ip?: string;
  /** Echados por el anfitrión (identificador e IP, solo en memoria): no pueden volver a entrar. */
  kicked?: Set<string>;
  /** Sala de espera sin nadie conectado: desde cuándo (la limpieza la cierra pasado un rato). */
  emptySince?: number;
  /** Plazo de la jugada de una persona (TURN_MS) y el estado al que corresponde. */
  turnTimer?: ReturnType<typeof setTimeout> | null;
  turnState?: GameState | null;
  /** Jugada de IA programada (para no programar dos a la vez). */
  botTimer?: ReturnType<typeof setTimeout> | null;
}

const rooms = new Map<string, Room>();

// --- Salas guardadas en disco ------------------------------------------------
// Así un reinicio del servidor no corta las partidas: al volver, cada jugador
// recupera su asiento con su identificador. El chat NO se guarda (es temporal).

const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const ROOMS_FILE = join(DATA_DIR, process.env.HOTEL_ROOMS_FILE ?? 'rooms.json');
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function saveRoomsNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  const data = [...rooms.values()].map((r) => ({
    code: r.code, state: r.state, touched: r.touched, created: r.created, private: r.private || undefined, max: r.max,
    seats: r.seats.map((s) => ({ name: s.name, token: s.token, bot: !!s.bot, away: !!s.away, ai: s.ai, color: s.color })),
  }));
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    // Solo legible por tu usuario: lleva los identificadores con los que cada jugador recupera su asiento.
    writeFileSync(`${ROOMS_FILE}.tmp`, JSON.stringify(data), { mode: 0o600 });
    renameSync(`${ROOMS_FILE}.tmp`, ROOMS_FILE); // escritura atómica: nunca queda a medias
  } catch (e) {
    console.error('No se pudieron guardar las salas:', e);
  }
}

/** Guarda poco después del último cambio (no en cada jugada). */
const saveRooms = () => { if (!saveTimer) saveTimer = setTimeout(saveRoomsNow, 1000); };

/** Contador de uso anónimo (stats.ts): solo cifras, en data/stats.json, sin enseñarse en la web. */
// --- Interruptor de emergencia ------------------------------------------------
// Si un día llega una oleada de gente a molestar: `touch data/lockdown` quita al momento la
// lista de salas abiertas de la portada (y con ella el aviso de sala nueva); con la palabra
// «rooms» dentro (`echo rooms > data/lockdown`), tampoco se pueden crear salas. Las partidas
// en curso siguen. Se quita borrando el archivo; sin reiniciar nada.
const LOCKDOWN_FILE = join(DATA_DIR, process.env.HOTEL_LOCKDOWN_FILE ?? 'lockdown');
let lockdownCache = { at: 0, mode: null as 'list' | 'rooms' | null };
function lockdown() {
  if (Date.now() - lockdownCache.at > 3000) {
    let mode: 'list' | 'rooms' | null = null;
    try { mode = readFileSync(LOCKDOWN_FILE, 'utf8').includes('rooms') ? 'rooms' : 'list'; } catch { /* sin archivo: normal */ }
    lockdownCache = { at: Date.now(), mode };
  }
  return lockdownCache.mode;
}

const stats = createStats(join(DATA_DIR, process.env.HOTEL_STATS_FILE ?? 'stats.json'));

function loadRooms() {
  if (!existsSync(ROOMS_FILE)) return;
  try {
    const data = JSON.parse(readFileSync(ROOMS_FILE, 'utf8')) as {
      code: string; state: GameState | null; touched: number; created?: number; private?: boolean; max?: number; seats: { name: string; token: string; bot: boolean; away: boolean; ai?: AiLevel; color?: number }[];
    }[];
    for (const r of data) {
      // (Nadie está conectado aún: cuenta desde ahora, y quien vuelva a tiempo sigue anunciado.)
      rooms.set(r.code, {
        code: r.code, state: r.state, touched: r.touched, created: r.created ?? r.touched, chat: [], private: r.private || undefined, max: r.max, emptySince: Date.now(),
        seats: r.seats.map((s) => ({ name: s.name, token: s.token, socket: null, voice: false, bot: s.bot || undefined, away: s.away || undefined, ai: s.ai && levelOf(s.ai), color: s.color })),
      });
    }
    // Tras el reinicio nadie está conectado: los que no vuelvan a tiempo, los cubre la IA.
    for (const r of rooms.values()) for (const seat of r.seats) watchAway(r, seat);
    console.log(`📂 ${data.length} sala(s) recuperada(s) del disco`);
  } catch (e) {
    console.error('No se pudieron leer las salas guardadas:', e);
  }
}

// Al cerrar el servidor (Ctrl-C), se guarda todo al momento.
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { saveRoomsNow(); process.exit(0); });
const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

function newCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code: string;
  do code = Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

const lobbyOf = (room: Room): LobbyInfo => ({
  room: room.code,
  players: room.seats.map((s, i) => ({ name: s.name, connected: s.bot || s.socket !== null, voice: s.voice, listen: (s.voice && s.listen) || undefined, bot: !!s.bot, away: !!s.away, idle: (s.away && !!s.socket) || undefined, ai: s.bot ? s.ai ?? 'normal' : undefined, color: colorOf(room, i) })),
  host: hostOf(room),
  private: room.private || undefined,
  max: maxOf(room),
});

/** Personas (no IA) que hacen falta para empezar una partida online. */
const MIN_HUMANS = 2;

/** Color de un asiento; los de la sala, para empezar la partida. */
const colorOf = (room: Room, i: number) => room.seats[i].color ?? i;
const roomColors = (room: Room) => room.seats.map((_, i) => colorOf(room, i));
/** Color para un asiento nuevo: el que prefiere si está libre; si no, el primero libre. */
const pickColor = (room: Room, prefer?: number) => freeColor(roomColors(room), prefer);

/** Máximo de jugadores de la sala (entre MIN_PLAYERS y MAX_PLAYERS). */
function maxOf(room: Room) { return room.max ?? MAX_PLAYERS; }
const validMax = (n: unknown): n is number => isInt(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS;

/** Salas abiertas para la portada: sin empezar, con sitio y públicas. Si no queda nadie
 *  conectado, se dejan de anunciar a los LOBBY_LISTED_MS (unirse a una sala vacía no lleva a
 *  ninguna partida); primero, las que tienen a alguien conectado. */
const openRooms = (): OpenRoom[] =>
  lockdown() ? [] : [...rooms.values()]
    // (Las de un nombre que ya no se admite, guardadas de antes, tampoco salen.)
    .filter((r) => !r.state && !r.private && r.seats.length < maxOf(r) && !badName(r.seats[hostOf(r)]?.name ?? ''))
    .filter((r) => humansConnected(r) || Date.now() - (r.emptySince ?? 0) < LOBBY_LISTED_MS)
    .sort((a, b) => Number(humansConnected(b)) - Number(humansConnected(a)) || b.touched - a.touched)
    .slice(0, 100) // (la portada enseña 4; las demás, en «Ver las N salas»)
    .map((r) => ({ room: r.code, host: r.seats[hostOf(r)]?.name ?? '', players: r.seats.length, max: maxOf(r), live: humansConnected(r) || undefined, waitingMin: Math.floor((Date.now() - r.created) / 60_000) }));

/** Lo que pasa ahora mismo, para la portada: partidas online en marcha (con al menos dos
 *  personas conectadas: una sola contra la IA no cuenta), personas conectadas a alguna sala y
 *  partidas locales y gente en la web aparte de quien pregunta (`self`, su identificador del
 *  contador de uso). Solo cifras del momento, sin nombres ni totales. */
const liveNow = (self: string) => {
  let games = 0, players = 0;
  for (const r of rooms.values()) {
    const humans = r.seats.filter((s) => !s.bot && s.socket).length;
    if (r.state && r.state.phase.t !== 'over' && humans >= MIN_HUMANS) games++;
    players += humans;
  }
  return { games, players, local: stats.localNow(), others: stats.othersNow(self) };
};

function send(ws: WebSocket, msg: ServerMsg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// --- TURN de Cloudflare (chat de voz) ----------------------------------------------
// Con solo STUN, la voz no conecta tras algunos routers o redes móviles: el TURN reenvía el
// audio. La clave va en data/turn.json ({ "keyId": "…", "apiToken": "…" }, fuera de git) o en
// HOTEL_TURN_KEY_ID y HOTEL_TURN_API_TOKEN (Docker: compose.yaml), y nunca sale del servidor:
// a cada jugador se le dan credenciales que caducan en un día.
const TURN_FILE = join(DATA_DIR, process.env.HOTEL_TURN_FILE ?? 'turn.json');
const TURN_ENV = process.env.HOTEL_TURN_KEY_ID && process.env.HOTEL_TURN_API_TOKEN
  ? { keyId: process.env.HOTEL_TURN_KEY_ID, apiToken: process.env.HOTEL_TURN_API_TOKEN }
  : null;
const ICE_TTL_S = 86_400;
let ice: { servers: unknown[]; until: number } | null = null;
let iceAsk: Promise<unknown[] | null> | null = null;

async function iceServers(): Promise<unknown[] | null> {
  if (ice && Date.now() < ice.until) return ice.servers;
  if (!TURN_ENV && !existsSync(TURN_FILE)) return null;
  iceAsk ??= (async () => {
    try {
      const { keyId, apiToken } = TURN_ENV ?? JSON.parse(readFileSync(TURN_FILE, 'utf8')) as { keyId: string; apiToken: string };
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: ICE_TTL_S }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { iceServers: servers } = await res.json() as { iceServers: unknown[] };
      // Se renuevan a mitad de su vida: quien las reciba aún tiene medio día de margen.
      ice = { servers, until: Date.now() + (ICE_TTL_S * 1000) / 2 };
      return servers;
    } catch (e) {
      console.error('No se pudieron pedir las credenciales TURN:', e);
      return null;
    } finally {
      iceAsk = null;
    }
  })();
  return iceAsk;
}

async function sendIce(ws: WebSocket) {
  const servers = await iceServers();
  if (servers) send(ws, { t: 'ice', servers: servers as RTCIceServerInfo[] });
}

function broadcast(room: Room) {
  room.touched = Date.now();
  saveRooms();
  const lobby = lobbyOf(room);
  room.seats.forEach((seat, you) => {
    if (!seat.socket) return;
    send(seat.socket, room.state ? { t: 'state', state: room.state, lobby, you } : { t: 'lobby', lobby, you });
  });
  watchTurn(room);
}

/**
 * Plazo de cada jugada: si a quien le toca (conectado) no mueve en TURN_MS, la IA juega esa
 * jugada por él; tras TURN_STRIKES seguidas, se queda con su asiento hasta que vuelva («back»).
 * Si no, alguien con la pestaña abierta y sin jugar dejaba la partida parada para siempre.
 */
function watchTurn(room: Room) {
  const st = room.state;
  if (room.turnTimer && room.turnState === st) return; // (el mismo turno: el plazo sigue)
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = null;
  if (!st || st.phase.t === 'over') return;
  const actor = actorToMove(st);
  const s = actor === null ? undefined : room.seats[actor];
  if (actor === null || !s || botPlays(s) || !s.socket) return; // (desconectado: watchAway)
  room.turnState = st;
  room.turnTimer = setTimeout(() => {
    room.turnTimer = null;
    if (room.state !== st || !rooms.has(room.code) || !s.socket || botPlays(s)) return;
    s.strikes = (s.strikes ?? 0) + 1;
    if (s.strikes >= TURN_STRIKES) {
      s.away = true;
      notice(room, bi('⏱️ {who} no responde: la IA juega en su lugar hasta que vuelva.', "⏱️ {who} isn't responding: the AI plays for them until they're back.", { who: s.name }));
      broadcast(room);
      scheduleBot(room);
      return;
    }
    notice(room, bi('⏱️ {who} tardaba demasiado: la IA ha jugado su turno.', '⏱️ {who} took too long: the AI played for them.', { who: s.name }));
    play(room, actor, decide(st, actor));
  }, Number(process.env.HOTEL_TURN_MS ?? TURN_MS));
}

/** Caracteres de control y de cambio de dirección del texto: fuera de nombres y mensajes. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** Las personas no pueden llamarse como una IA (ni contener su nombre). */
const BOT_NAME_TAKEN = bi('Ese nombre es de una IA: elige otro', "That's an AI's name: choose another");
/** Nombres que no se admiten (salen en la portada): insultos, enlaces y los del sistema. */
const nameError = (name: string) => {
  const why = badName(name);
  return why === 'reserved' ? bi('Ese nombre está reservado: elige otro', 'That name is reserved: choose another')
    : why ? bi('Ese nombre no está permitido: elige otro', "That name isn't allowed: choose another") : null;
};
const clean = (name: string) => name.replace(CONTROL_CHARS, '').trim().slice(0, NAME_MAX) || bi('Jugador', 'Player');

// --- IA -----------------------------------------------------------------------

/** Anfitrión: el primer asiento humano (si el anfitrión abandona, pasa al siguiente). */
const hostOf = (room: Room) => {
  const live = room.seats.findIndex((s) => !s.bot && s.socket);
  return live >= 0 ? live : Math.max(0, room.seats.findIndex((s) => !s.bot));
};

const humansConnected = (room: Room) => room.seats.some((s) => !s.bot && s.socket);
/** Asiento que mueve la IA: los jugadores IA y los humanos ausentes. */
const botPlays = (s: Seat | undefined) => !!s && (s.bot || s.away);

function sendReaction(room: Room, from: number, emoji: string) {
  for (const s of room.seats) if (s.socket) send(s.socket, { t: 'react', from, emoji });
}

/** Mensaje del sistema en el chat (llegadas, salidas…). */
const notice = (room: Room, text: string) => postChat(room, -1, text);

/** En plena partida, si el jugador no vuelve en AWAY_MS, la IA juega en su lugar. */
function watchAway(room: Room, s: Seat) {
  if (!room.state || room.state.phase.t === 'over' || s.awayTimer || s.bot || s.away) return;
  s.awayTimer = setTimeout(() => {
    s.awayTimer = null;
    if (s.socket || !rooms.has(room.code) || !room.state || room.state.phase.t === 'over') return;
    s.away = true;
    broadcast(room);
    notice(room, bi('🔌 {who} se ha desconectado: la IA juega en su lugar hasta que vuelva.', "🔌 {who} disconnected: the AI plays for them until they're back.", { who: s.name }));
    scheduleBot(room);
  }, AWAY_MS);
}

function postChat(room: Room, from: number, text: string) {
  const m: ChatMsg = { from, name: room.seats[from]?.name, text, at: Date.now() };
  room.chat.push(m);
  if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
  for (const s of room.seats) if (s.socket) send(s.socket, { t: 'chat', msg: m });
}

/** Aplica una jugada (de quien sea), difunde el estado y deja que las IA comenten y jueguen. */
function play(room: Room, seat: number, action: Action): string | null {
  if (!room.state) return bi('La partida no ha empezado', "The game hasn't started");
  const prev = room.state;
  const r = apply(prev, seat, action, rng);
  if (!r.ok) return r.error;
  room.state = r.state;
  broadcast(room);
  const anim = animationMs(prev, r.state);
  // Comentarios de las IA (como mucho uno por jugada).
  const talkers = room.seats.map((s, i) => (s.bot ? i : -1)).filter((i) => i >= 0);
  for (const b of talkers.sort(() => Math.random() - 0.5)) {
    const line = react(prev, r.state, seat, action, b);
    if (line) { setTimeout(() => rooms.has(room.code) && postChat(room, b, line), anim + 600 + Math.random() * 1200); break; }
  }
  // Y alguna reacción con emoji (una como mucho).
  for (const b of talkers.sort(() => Math.random() - 0.5)) {
    const e = reactEmoji(prev, r.state, seat, action, b);
    if (e) { setTimeout(() => rooms.has(room.code) && sendReaction(room, b, e), anim + 300 + Math.random() * 700); break; }
  }
  scheduleBot(room, anim);
  return null;
}

/** Si le toca a una IA, juega tras una pausa (y tras la animación de la jugada anterior). */
function scheduleBot(room: Room, waitMs = 0) {
  if (!room.state || room.state.phase.t === 'over' || room.botTimer) return;
  const actor = actorToMove(room.state);
  if (actor === null || !botPlays(room.seats[actor])) return;
  if (!humansConnected(room)) return; // sin humanos, las IA esperan
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.state || !rooms.has(room.code)) return;
    // Mientras esperaba pudo cambiar el turno, volver el jugador o irse todos: se comprueba
    // de nuevo y, si toca otra cosa, se vuelve a programar (si no, la partida se quedaba parada).
    if (actorToMove(room.state) !== actor || !botPlays(room.seats[actor]) || !humansConnected(room)) {
      scheduleBot(room);
      return;
    }
    play(room, actor, decide(room.state, actor));
  }, waitMs + BOT_THINK_MS + Math.random() * BOT_THINK_JITTER_MS);
}

// --- HTTP: archivos estáticos de dist/ --------------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

/** IPs de este equipo en la red local (para el enlace de invitación con QR). */
const lanIps = () =>
  Object.values(networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address)
    // Primero las típicas de casa (192.168…, 10…).
    .sort((a, b) => Number(!a.startsWith('192.168.')) - Number(!b.startsWith('192.168.')));

/** Cabeceras de seguridad para todo lo que sirve el servidor. */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
    "media-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

const http = createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let url: string;
  try {
    url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    // Aviso de la web para el contador de uso: se apunta y no devuelve nada.
    if (url === '/api/hi') {
      const q = new URL(req.url ?? '/', 'http://x').searchParams;
      const e = q.get('e') as StatsEvent, s = q.get('s') ?? '', m = q.get('m') as StatsMode;
      if (STATS_EVENTS.includes(e) && STATS_MODES.includes(m) && /^[a-z0-9]{8,40}$/.test(s)) stats.hit(e, s, m);
      res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
      return;
    }
  } catch {
    res.writeHead(400).end(); // dirección mal formada (antes tumbaba el servidor)
    return;
  }
  if (url.includes('\0')) { res.writeHead(400).end(); return; }
  if (url === '/api/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(openRooms()));
    return;
  }
  if (url === '/api/live') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(liveNow(new URL(req.url ?? '/', 'http://x').searchParams.get('s') ?? '')));
    return;
  }
  if (url === '/api/lan') {
    // Solo para quien está en casa: a través de un túnel/proxy público no se enseña la red local.
    // En Docker (HOTEL_LAN=0) las IPs de «casa» son las de la red interna del contenedor: no sirven.
    const viaProxy = !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']) || process.env.HOTEL_LAN === '0';
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ips: viaProxy ? [] : lanIps(), port: PORT }));
    return;
  }
  let file = normalize(join(DIST, url));
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
  // Nunca servir archivos ocultos (.DS_Store de macOS, etc.): filtrarían nombres del equipo.
  if (url.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(404).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end('Compila primero con: npm run build'); return; }
  // Caché: lo de assets/ lleva un hash en el nombre (cambia si cambia el contenido), así que se
  // guarda para siempre. Lo demás (la página, los sprites, las tarjetas…) se llama siempre igual:
  // el navegador pregunta cada vez si ha cambiado y, si no, recibe un 304 sin volver a bajarlo.
  // (Antes no había cabeceras y un navegador podía seguir enseñando un sprite viejo.)
  const st = statSync(file);
  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers: Record<string, string> = {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
    'Last-Modified': st.mtime.toUTCString(),
  };
  const since = Date.parse(req.headers['if-modified-since'] ?? '');
  if (req.headers['if-none-match'] === etag || (!req.headers['if-none-match'] && since >= Math.floor(st.mtimeMs / 1000) * 1000)) {
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});

// --- WebSocket ----------------------------------------------------------------

const wss = new WebSocketServer({ server: http, path: WS_PATH, maxPayload: MAX_MSG_BYTES });

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

/** ¿Tiene el mensaje la forma esperada? (llega de cualquiera: no se da nada por supuesto) */
function validMsg(m: unknown): m is ClientMsg {
  if (!m || typeof m !== 'object') return false;
  const x = m as Record<string, unknown>;
  switch (x.t) {
    case 'create': return isStr(x.name, 64) && isStr(x.token, 100) && x.token.length >= 8 && (x.max === undefined || isInt(x.max)) && (x.color === undefined || isInt(x.color));
    case 'color': return isInt(x.color) && (x.seat === undefined || isInt(x.seat));
    case 'maxPlayers': return isInt(x.max);
    case 'join': return isStr(x.room, 8) && isStr(x.name, 64) && isStr(x.token, 100) && x.token.length >= 8 && (x.color === undefined || isInt(x.color));
    case 'start': case 'rematch': case 'resign': case 'back': return true;
    case 'addBot': return x.lang === undefined || isLang(x.lang);
    case 'removeBot': case 'kick': return isInt(x.seat);
    case 'botLevel': return isInt(x.seat) && AI_LEVELS.includes(x.level as AiLevel);
    case 'chat': return isStr(x.text, 2000);
    case 'react': return isStr(x.emoji, 16);
    case 'voice': return typeof x.on === 'boolean' && (x.listen === undefined || typeof x.listen === 'boolean');
    case 'private': return typeof x.on === 'boolean';
    case 'rtc': return isInt(x.to) && !!x.data && typeof x.data === 'object';
    case 'action': return !!x.action && typeof x.action === 'object';
    default: return false;
  }
}

/** Salas creadas por cada IP en la última hora. */
const roomsByIp = new Map<string, number[]>();
/** IP de cada conexión (para que no vuelva quien ha echado el anfitrión). */
const ipOf = new WeakMap<WebSocket, string>();
/** El anfitrión te ha echado de la sala (el cliente lo reconoce por el principio del texto). */
const KICKED = bi('Te han echado de la sala', 'You were removed from the room');
/** Conexiones abiertas y uniones fallidas recientes de cada IP. */
const connsByIp = new Map<string, number>();
const badJoinsByIp = new Map<string, number[]>();

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/**
 * Detrás de un proxy propio (nginx, Caddy… en Docker) las conexiones no llegan de este equipo,
 * sino de la red interna: con HOTEL_TRUST_PROXY=1 se cree su X-Forwarded-For. Solo debe ponerse
 * si el puerto del juego NO está abierto a internet directamente (si no, se la inventarían).
 */
const TRUST_PROXY = process.env.HOTEL_TRUST_PROXY === '1';
/**
 * IP de quien se conecta, para los límites. Detrás del túnel todas las conexiones llegan
 * desde este mismo ordenador y la IP real viene en la cabecera de Cloudflare; esa cabecera
 * solo se cree si la conexión llega de aquí (si no, cualquiera podría inventársela).
 * Las IPv6 se agrupan por su /64: a una casa le dan millones de direcciones.
 */
function ipKey(req: import('node:http').IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? '?';
  const header = req.headers['cf-connecting-ip'];
  // El proxy añade la IP que ve al final de la lista; las de antes las pone el cliente.
  const forwarded = req.headers['x-forwarded-for'];
  const proxied = TRUST_PROXY && typeof forwarded === 'string' ? forwarded.split(',').pop()!.trim() : '';
  let ip = LOOPBACK.has(remote) && typeof header === 'string' && header.length < 64 ? header.trim()
    : proxied && proxied.length < 64 ? proxied : remote;
  // IIS (ARR) añade el puerto del cliente: «1.2.3.4:5678» o «[2001:db8::1]:5678».
  ip = ip.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^\[([^\]]+)\](:\d+)?$/, '$1');
  ip = ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).join(':') + '::/64';
}

wss.on('connection', (ws, req) => {
  if (wss.clients.size > MAX_CONNECTIONS) { ws.close(1013, 'busy'); return; }
  const ip = ipKey(req);
  ipOf.set(ws, ip);
  const open = (connsByIp.get(ip) ?? 0) + 1;
  if (open > CONNECTIONS_PER_IP) { ws.close(1013, 'too many connections'); return; }
  connsByIp.set(ip, open);
  ws.on('close', () => { const n = (connsByIp.get(ip) ?? 1) - 1; if (n > 0) connsByIp.set(ip, n); else connsByIp.delete(ip); });
  /** Apunta una unión fallida; true si esta IP ya ha probado demasiados códigos. */
  const failedJoin = () => {
    const now = Date.now();
    const recent = [...(badJoinsByIp.get(ip) ?? []).filter((t) => now - t < 600_000), now];
    badJoinsByIp.set(ip, recent);
    return ++badJoins > MAX_BAD_JOINS || recent.length > BAD_JOINS_PER_IP;
  };
  let room: Room | null = null;
  let seat = -1;
  let badJoins = 0;
  let tokens = MSG_BURST;
  let last = Date.now();
  const error = (e: string) => send(ws, { t: 'error', error: e });
  // Mensaje demasiado grande o conexión rota: se cierra esa conexión y ya está.
  ws.on('error', () => ws.terminate());

  ws.on('message', (raw) => {
    // Límite de ritmo: si una conexión manda demasiado, se corta.
    const now = Date.now();
    tokens = Math.min(MSG_BURST, tokens + ((now - last) / 1000) * MSG_PER_SEC);
    last = now;
    if (--tokens < 0) { ws.close(1008, 'rate'); return; }
    let msg: unknown;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!validMsg(msg)) return;
    // El asiento se busca en cada mensaje: si el anfitrión quita una IA, los demás cambian de sitio.
    if (room) seat = room.seats.findIndex((s) => s.socket === ws);
    if (room && seat < 0) room = null;
    try {
      handle(msg);
    } catch (e) {
      console.error('Mensaje que ha fallado:', (msg as { t: string }).t, e);
      error(bi('Algo ha fallado en el servidor', 'Something went wrong on the server'));
    }
  });

  function handle(msg: ClientMsg) {
    // Una conexión solo ocupa un asiento: si crea o se une a otra sala, deja el anterior.
    if ((msg.t === 'create' || msg.t === 'join') && room && seat >= 0) { detach(room, ws); room = null; seat = -1; }
    if (msg.t === 'create') {
      if (clashesWithBot(clean(msg.name))) return error(BOT_NAME_TAKEN);
      const bad = nameError(clean(msg.name));
      if (bad) return error(bad);
      if (lockdown() === 'rooms') return error(bi('Ahora mismo no se pueden crear salas nuevas; prueba más tarde', "New rooms can't be created right now; try again later"));
      if (rooms.size >= MAX_ROOMS) return error(bi('El servidor está lleno, prueba más tarde', 'The server is full, try again later'));
      const recent = (roomsByIp.get(ip) ?? []).filter((t) => Date.now() - t < 3600_000);
      if (recent.length >= ROOMS_PER_IP_PER_HOUR) return error(bi('Has creado demasiadas salas; espera un rato', "You've created too many rooms; wait a while"));
      if ([...rooms.values()].filter((r) => !r.state && r.ip === ip).length >= LOBBIES_PER_IP) return error(bi('Ya tienes varias salas abiertas esperando; cierra alguna', 'You already have several rooms waiting; close one'));
      roomsByIp.set(ip, [...recent, Date.now()]);
      room = { code: newCode(), seats: [], state: null, touched: Date.now(), created: Date.now(), chat: [], max: validMax(msg.max) ? msg.max : undefined, ip };
      rooms.set(room.code, room);
      room.seats.push({ name: clean(msg.name), token: msg.token, socket: ws, voice: false, color: pickColor(room, msg.color) });
      seat = 0;
      broadcast(room);
      void sendIce(ws);
      return;
    }

    if (msg.t === 'join') {
      // Quien ya ha probado muchos códigos no puede seguir (ni siquiera con uno bueno).
      const recentBad = (badJoinsByIp.get(ip) ?? []).filter((t) => Date.now() - t < 600_000).length;
      if (recentBad >= BAD_JOINS_PER_IP) { error(bi('Demasiados intentos: espera unos minutos', 'Too many tries: wait a few minutes')); ws.close(1008, 'too many tries'); return; }
      const r = rooms.get(msg.room.trim().toUpperCase());
      if (!r) {
        if (failedJoin()) { ws.close(1008, 'too many tries'); return; }
        return error(bi('No existe esa sala', 'That room doesn\'t exist'));
      }
      const again = r.seats.findIndex((s) => s.token === msg.token);
      if (again >= 0) {
        // Reconexión: recupera su sitio (y su turno, si la IA lo estaba llevando).
        const s = r.seats[again];
        // Otra pestaña con la misma sesión: la anterior se cierra con un código propio para
        // que no intente reconectar (si no, las dos se echaban una a otra sin fin).
        if (s.socket && s.socket !== ws) send(s.socket, { t: 'error', error: bi('Has abierto esta partida en otra pestaña', 'You opened this game in another tab') });
        s.socket?.close(4001, 'replaced');
        s.socket = ws;
        seat = again;
        if (s.awayTimer) { clearTimeout(s.awayTimer); s.awayTimer = null; }
        if (s.away) {
          s.away = false;
          notice(r, bi('👋 {who} ha vuelto.', '👋 {who} is back.', { who: s.name }));
          // Si la IA ya iba a mover por él, se cancela: vuelve a jugar él.
          if (r.botTimer && r.state && actorToMove(r.state) === again) { clearTimeout(r.botTimer); r.botTimer = null; }
        }
      } else {
        if (r.state || r.seats.length >= maxOf(r)) {
          if (failedJoin()) { ws.close(1008, 'too many tries'); return; }
          return error(r.state ? bi('La partida ya ha empezado', 'The game has already started') : bi('La sala está llena', 'The room is full'));
        }
        // Quien echó el anfitrión no vuelve (los que ya están, aunque compartan IP, sí reconectan).
        if (r.kicked?.has(msg.token) || r.kicked?.has(ip)) return error(KICKED);
        // Ni el nombre de una IA ni el de otra persona de la sala (se confundirían).
        const name = clean(msg.name);
        if (clashesWithBot(name)) return error(BOT_NAME_TAKEN);
        const bad = nameError(name);
        if (bad) return error(bad);
        if (r.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) return error(bi('Ya hay alguien con ese nombre en la sala: elige otro', 'Someone in the room already has that name: choose another'));
        r.seats.push({ name, token: msg.token, socket: ws, voice: false, color: pickColor(r, msg.color) });
        seat = r.seats.length - 1;
      }
      room = r;
      broadcast(r);
      send(ws, { t: 'chatHistory', messages: r.chat });
      void sendIce(ws);
      scheduleBot(r); // si las IA esperaban a que volviera alguien
      return;
    }

    // (Al salir de una sala aún pueden llegar avisos de voz: sin sala, se ignoran sin error.)
    if (!room) return msg.t === 'voice' ? undefined : error(bi('No estás en ninguna sala', 'You\'re not in a room'));

    if (msg.t === 'start') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede empezar', 'Only the host can start'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      if (room.seats.length < MIN_PLAYERS) return error(bi('Hacen falta al menos {n} jugadores', 'At least {n} players are needed', { n: MIN_PLAYERS }));
      // Online es para jugar con otras personas (la IA, de relleno): solo contra la IA, partida local.
      if (room.seats.filter((s) => !s.bot).length < MIN_HUMANS) return error(bi('Hacen falta al menos 2 personas: para jugar solo contra la IA, usa la partida local', 'At least 2 people are needed: to play alone against the AI, use a local game'));
      room.state = newGame(room.seats.map((s) => s.name), { bots: room.seats.flatMap((s, i) => (s.bot ? [i] : [])), levels: Object.fromEntries(room.seats.map((s, i) => [i, s.ai ?? 'normal'])), colors: roomColors(room) });
      stats.onlineGame();
      broadcast(room);
      for (const s of room.seats) if (!s.bot && !s.socket) watchAway(room, s);
      const bots = room.seats.map((s, i) => (s.bot ? i : -1)).filter((i) => i >= 0);
      if (bots.length) {
        const b = bots[Math.floor(Math.random() * bots.length)];
        const r = room;
        setTimeout(() => postChat(r, b, bi('¡Suerte a todos! 🍀', 'Good luck, everyone! 🍀')), 1200);
      }
      scheduleBot(room);
      return;
    }

    if (msg.t === 'rematch') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede pedir la revancha', 'Only the host can ask for a rematch'));
      if (room.state?.phase.t !== 'over') return error(bi('La partida no ha terminado', 'The game isn\'t over'));
      room.state = newGame(room.seats.map((s) => s.name), { bots: room.seats.flatMap((s, i) => (s.bot ? [i] : [])), levels: Object.fromEntries(room.seats.map((s, i) => [i, s.ai ?? 'normal'])), colors: roomColors(room) });
      stats.onlineGame();
      broadcast(room);
      postChat(room, seat, bi('🔁 ¡Revancha!', '🔁 Rematch!'));
      // Quien ya no está conectado lo cubrirá la IA si no vuelve a tiempo.
      for (const s of room.seats) if (!s.bot && !s.socket) watchAway(room, s);
      scheduleBot(room);
      return;
    }

    if (msg.t === 'resign') {
      // Abandona la partida: su asiento pasa a ser de la IA, con su dinero y sus hoteles.
      if (!room.state || room.state.phase.t === 'over') return error(bi('No hay partida en curso', 'There is no game in progress'));
      const s = room.seats[seat];
      if (s.awayTimer) { clearTimeout(s.awayTimer); s.awayTimer = null; }
      s.bot = true; s.ai = 'normal'; s.away = false; s.voice = false; s.socket = null;
      s.token = `bot:resigned:${Math.random()}`; // ya no puede volver a ese asiento
      room.state = { ...room.state, players: room.state.players.map((p, i) => (i === seat ? { ...p, bot: true, ai: 'normal' } : p)) };
      broadcast(room);
      notice(room, bi('🏳️ {who} abandona la partida: la IA sigue con sus hoteles y su dinero.', '🏳️ {who} leaves the game: the AI carries on with their hotels and money.', { who: s.name }));
      scheduleBot(room);
      ws.close();
      return;
    }

    if (msg.t === 'addBot') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede añadir IA', 'Only the host can add AI players'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      if (room.seats.length >= maxOf(room)) return error(bi('La sala está llena', 'The room is full'));
      const used = new Set(room.seats.map((s) => s.name));
      // Nombre de robot en el idioma del anfitrión (el que la añade).
      const name = randomBotName(msg.lang ?? 'es', [...used]) ?? `${msg.lang === 'en' ? 'AI' : msg.lang === 'de' ? 'KI' : 'IA'} ${room.seats.length + 1}`;
      room.seats.push({ name, token: `bot:${name}:${Math.random()}`, socket: null, voice: false, bot: true, color: pickColor(room) });
      broadcast(room);
      const r = room;
      const token = room.seats[room.seats.length - 1].token;
      setTimeout(() => {
        // Se busca por su identificador: si mientras tanto se quitó otra IA, su asiento cambió.
        const i = r.seats.findIndex((x) => x.token === token);
        if (i >= 0) postChat(r, i, bi('¡Hola! Soy {who} 🤖', "Hi! I'm {who} 🤖", { who: name }));
      }, 600);
      return;
    }

    if (msg.t === 'color') {
      // Cada uno el suyo; el anfitrión, también el de las IA. Solo colores libres.
      const target = msg.seat ?? seat;
      const s = target >= 0 && target < room.seats.length ? room.seats[target] : null;
      if (!s || (target !== seat && !(s.bot && seat === hostOf(room)))) return error(bi('No puedes cambiar ese color', "You can't change that colour"));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      if (!Number.isInteger(msg.color) || msg.color < 0 || msg.color >= PLAYER_COLORS.length) return;
      if (roomColors(room).some((c, i) => c === msg.color && i !== target)) return error(bi('Ese color ya lo tiene otro jugador', 'Another player already has that colour'));
      s.color = msg.color;
      broadcast(room);
      return;
    }

    if (msg.t === 'maxPlayers') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede cambiar eso', 'Only the host can change that'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      if (!validMax(msg.max)) return;
      if (msg.max < room.seats.length) return error(bi('Ya hay {n} jugadores en la sala', 'There are already {n} players in the room', { n: room.seats.length }));
      room.max = msg.max;
      broadcast(room);
      return;
    }

    if (msg.t === 'private') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede cambiar eso', 'Only the host can change that'));
      room.private = !!msg.on || undefined;
      broadcast(room);
      return;
    }

    if (msg.t === 'botLevel') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede cambiar la IA', 'Only the host can change the AI'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      const s = msg.seat >= 0 && msg.seat < room.seats.length ? room.seats[msg.seat] : null;
      if (!s?.bot || !AI_LEVELS.includes(msg.level)) return;
      s.ai = msg.level;
      broadcast(room);
      return;
    }

    if (msg.t === 'removeBot') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede quitar IA', 'Only the host can remove AI players'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      if (msg.seat < 0 || msg.seat >= room.seats.length || !room.seats[msg.seat].bot) return error(bi('Ese jugador no es una IA', 'That player isn\'t an AI'));
      removeSeat(room, msg.seat);
      broadcast(room);
      return;
    }

    if (msg.t === 'kick') {
      if (seat !== hostOf(room)) return error(bi('Solo el anfitrión puede echar a alguien', 'Only the host can remove someone'));
      if (room.state) return error(bi('La partida ya ha empezado', 'The game has already started'));
      const s = msg.seat >= 0 && msg.seat < room.seats.length ? room.seats[msg.seat] : null;
      if (!s || s.bot || msg.seat === seat) return;
      // No puede volver: ni con su identificador ni desde su IP (otra pestaña tendría otro).
      room.kicked ??= new Set();
      room.kicked.add(s.token);
      if (s.socket) {
        room.kicked.add(ipOf.get(s.socket) ?? '');
        send(s.socket, { t: 'error', error: KICKED });
        s.socket.close(4002, 'kicked');
        s.socket = null;
      }
      removeSeat(room, msg.seat);
      broadcast(room);
      return;
    }

    if (msg.t === 'chat') {
      // (Sin enlaces: en un juego de mesa no hacen falta, y es lo primero que traería el spam.)
      const text = unlink(msg.text.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LEN));
      if (!text) return;
      const me = room.seats[seat];
      if (me.chattedAt && Date.now() - me.chattedAt < CHAT_GAP_MS) return;
      me.chattedAt = Date.now();
      const m: ChatMsg = { from: seat, name: me.name, text, at: Date.now() };
      room.chat.push(m);
      if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
      room.touched = Date.now();
      for (const s2 of room.seats) if (s2.socket) send(s2.socket, { t: 'chat', msg: m });
      // Una de las IA (si hay) contesta a veces.
      const bots = room.seats.map((s2, i) => (s2.bot ? i : -1)).filter((i) => i >= 0).sort(() => Math.random() - 0.5);
      for (const b of bots) {
        const line = reply(text, room.seats[seat].name, b, room.state);
        if (line) { const r = room; setTimeout(() => rooms.has(r.code) && postChat(r, b, line), 900 + Math.random() * 1600); break; }
      }
      return;
    }

    if (msg.t === 'react') {
      if (!REACTIONS.includes(msg.emoji)) return;
      const s = room.seats[seat];
      const now = Date.now();
      if (s.reactedAt && now - s.reactedAt < 600) return;
      s.reactedAt = now;
      sendReaction(room, seat, msg.emoji);
      return;
    }

    if (msg.t === 'voice') {
      room.seats[seat].voice = !!msg.on;
      room.seats[seat].listen = (!!msg.on && !!msg.listen) || undefined;
      broadcast(room);
      return;
    }

    if (msg.t === 'rtc') {
      // Señalización de voz: se reenvía tal cual al otro jugador; el audio no pasa por aquí.
      // (Solo a quien está en el chat de voz: a los demás no les sirve de nada.)
      if (msg.to < 0 || msg.to >= room.seats.length || !room.seats[msg.to].voice) return;
      const target = room.seats[msg.to].socket;
      if (target && msg.to !== seat) send(target, { t: 'rtc', from: seat, data: msg.data });
      return;
    }

    if (msg.t === 'back') {
      const s = room.seats[seat];
      if (!s.away) return;
      s.away = false;
      s.strikes = 0;
      notice(room, bi('👋 {who} ha vuelto.', '👋 {who} is back.', { who: s.name }));
      // Si la IA ya iba a mover por él, se cancela: vuelve a jugar él.
      if (room.botTimer && room.state && actorToMove(room.state) === seat) { clearTimeout(room.botTimer); room.botTimer = null; }
      broadcast(room);
      return;
    }

    if (msg.t === 'action') {
      const err = play(room, seat, msg.action);
      if (err) return error(err);
      room.seats[seat].strikes = 0;
    }
  }

  // 1000: se ha ido a propósito (botón de salir); cualquier otro cierre puede ser un corte.
  ws.on('close', (code) => { if (room) detach(room, ws, code === 1000); });
});

// Latido: un ping cada 25 s mantiene viva la conexión a través del túnel (Cloudflare corta
// los WebSocket que pasan unos 100 s sin tráfico, y en la sala de espera no hay ninguno) y
// detecta las conexiones muertas, que se cierran.
const HEARTBEAT_MS = 25_000;
const alive = new WeakMap<WebSocket, boolean>();
wss.on('connection', (ws) => { alive.set(ws, true); ws.on('pong', () => alive.set(ws, true)); });
setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) { ws.terminate(); continue; }
    alive.set(ws, false);
    try { ws.ping(); } catch { /* ya cerrada */ }
  }
}, HEARTBEAT_MS);

/** Sala de espera: margen para volver tras un corte antes de perder el asiento. */
const LOBBY_GRACE_MS = 45_000;

/** Partidas terminadas que se quedan sin nadie: se borran pasado este margen (por si recargan). */
const EMPTY_OVER_GRACE_MS = 2 * 60_000;

/**
 * Quita un asiento de la sala de espera. Los de detrás se renumeran, así que el chat se
 * renumera con ellos (si no, los mensajes salían con el nombre y el color de otro).
 */
function removeSeat(room: Room, i: number) {
  room.seats.splice(i, 1);
  for (const m of room.chat) {
    if (m.from === i) m.from = -2;
    else if (m.from > i) m.from--;
  }
  for (const s of room.seats) if (s.socket) send(s.socket, { t: 'chatHistory', messages: room.chat });
}

/** La conexión `ws` deja su asiento en `room` (se cierra o se va a otra sala).
 *  `leaving`: se va a propósito (si no, en la sala de espera se le guarda el sitio un rato). */
function detach(room: Room, ws: WebSocket, leaving = true) {
  const i = room.seats.findIndex((s) => s.socket === ws);
  if (i < 0) return;
  const s = room.seats[i];
  s.socket = null;
  s.voice = false;
  // Desde cuándo no queda nadie (para dejar de anunciarla y, a la media hora, cerrarla).
  if (!humansConnected(room)) room.emptySince = Date.now();
  if (!room.state) {
    // En la sala de espera, quien se va libera su asiento. Si es un corte de conexión, se le
    // guarda un rato (vuelve con su identificador); si no vuelve, se libera igual, salvo que
    // sea la última persona: la sala no se cierra si no es a propósito (se queda esperándola).
    // (Si la partida empieza entretanto, la IA juega por él hasta que vuelva.)
    const drop = () => {
      const k = room.seats.indexOf(s);
      if (k < 0 || s.socket || room.state || rooms.get(room.code) !== room) return;
      if (!leaving && !room.seats.some((x) => x !== s && !x.bot)) return;
      removeSeat(room, k);
      if (!room.seats.some((x) => !x.bot)) { rooms.delete(room.code); saveRooms(); return; }
      broadcast(room);
    };
    if (leaving) { drop(); return; }
    broadcast(room);
    setTimeout(drop, LOBBY_GRACE_MS);
    return;
  }
  broadcast(room);
  watchAway(room, s);
  // Partida terminada y sin nadie: se borra (con su chat) si en un par de minutos no vuelve nadie.
  if (room.state.phase.t === 'over' && !humansConnected(room)) {
    setTimeout(() => {
      if (rooms.get(room.code) === room && room.state?.phase.t === 'over' && !humansConnected(room)) { rooms.delete(room.code); saveRooms(); }
    }, EMPTY_OVER_GRACE_MS);
  }
}

// Las partidas sin actividad en 12 horas se borran; las que nadie juega (sin ningún jugador
// conectado), a las 3 horas: si no, unas cuantas abandonadas a propósito llenaban el servidor.
// Las salas de espera, cuando llevan media hora sin nadie conectado (si no, alguien que las
// creara y cortara la conexión a propósito podía llenar el servidor de salas vacías).
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (!r.state) {
      if (humansConnected(r)) r.emptySince = undefined;
      else if (!r.emptySince) r.emptySince = now;
      else if (now - r.emptySince > LOBBY_EMPTY_MS) { rooms.delete(code); saveRooms(); }
      continue;
    }
    const idle = now - r.touched;
    if (idle > 12 * 3600_000 || (idle > ABANDONED_MS && !humansConnected(r))) { rooms.delete(code); saveRooms(); }
  }
  for (const [map, ms] of [[roomsByIp, 3600_000], [badJoinsByIp, 600_000]] as const) {
    for (const [ip, times] of map) {
      const recent = times.filter((t) => now - t < ms);
      if (recent.length) map.set(ip, recent); else map.delete(ip);
    }
  }
}, Number(process.env.HOTEL_CLEANUP_MS ?? 10 * 60_000));

loadRooms();

// Red de seguridad: un error imprevisto se apunta en el registro, pero el servidor sigue en
// pie (las partidas de los demás no se cortan).
process.on('uncaughtException', (e) => console.error('Error no controlado:', e));
process.on('unhandledRejection', (e) => console.error('Promesa rechazada sin controlar:', e));

// Por defecto solo en loopback: el túnel de Cloudflare llega por localhost, y no hace falta
// (ni conviene) aceptar conexiones de la red local. HOST=0.0.0.0 para Docker o para jugar en
// la red de casa.
const HOST = process.env.HOST ?? '127.0.0.1';
http.listen(PORT, HOST, () => {
  console.log(`🏨 Servidor de Hotel en http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
