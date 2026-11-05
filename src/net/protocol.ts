import type { Action, GameState } from '../game/engine';
import type { Lang } from '../game/i18n';

export type ClientMsg =
  /** `color`: el que prefiere (índice de PLAYER_COLORS); si está cogido, le toca uno libre. */
  | { t: 'create'; name: string; token: string; max?: number; color?: number }
  | { t: 'join'; room: string; name: string; token: string; color?: number }
  /** Elige un color libre para su ficha (antes de empezar); el anfitrión, también el de una IA (`seat`). */
  | { t: 'color'; color: number; seat?: number }
  | { t: 'start' }
  | { t: 'action'; action: Action }
  /** Entra o sale del chat de voz. */
  /** `listen`: entra sin micrófono, solo a escuchar. */
  | { t: 'voice'; on: boolean; listen?: boolean }
  /** Señalización WebRTC para otro jugador de la sala (el servidor solo la reenvía). */
  | { t: 'rtc'; to: number; data: RtcSignal }
  /** Mensaje del chat de la sala. */
  | { t: 'chat'; text: string }
  /** El anfitrión añade o quita un jugador IA (antes de empezar). */
  | { t: 'addBot'; lang?: Lang }
  | { t: 'removeBot'; seat: number }
  /** El anfitrión echa a una persona de la sala de espera (no puede volver a entrar). */
  | { t: 'kick'; seat: number }
  /** El anfitrión cambia el carácter de una IA. */
  | { t: 'botLevel'; seat: number; level: 'easy' | 'normal' | 'hard' }
  /** El anfitrión pide la revancha: nueva partida en la misma sala. */
  | { t: 'rematch' }
  /** Reacción rápida (emoji que sale flotando sobre la ficha del jugador). */
  | { t: 'react'; emoji: string }
  /** Abandonar la partida: la IA sigue en su asiento. */
  | { t: 'resign' }
  /** El anfitrión oculta (o vuelve a mostrar) la sala en la lista de salas abiertas. */
  | { t: 'private'; on: boolean }
  /** El anfitrión cambia el máximo de jugadores de la sala (antes de empezar). */
  | { t: 'maxPlayers'; max: number }
  /** Vuelve a jugar quien la IA sustituía por no mover a tiempo. */
  | { t: 'back' };

/** Tiempo para cada jugada online: pasado, la IA juega esa por ti (y, si pasa varias
 *  veces seguidas, se queda con tu asiento hasta que pulses «Vuelvo a jugar»). */
export const TURN_MS = 90_000;
/** Jugadas seguidas sin mover a tiempo tras las que la IA se queda con el asiento. */
export const TURN_STRIKES = 3;

/** Emojis de reacción permitidos. */
export const REACTIONS = ['😂', '😱', '👏', '💸', '😡', '🎉'];

/** Mensaje del chat (solo vive en la memoria del servidor mientras dura la sala). */
export interface ChatMsg {
  /** Asiento que lo escribe; -1 = aviso del sistema; -2 = alguien que ya se fue de la sala. */
  from: number;
  /** Nombre de quien lo escribe (los asientos se renumeran si alguien se va de la sala de espera). */
  name?: string;
  text: string;
  at: number;
}

export const CHAT_MAX_LEN = 200;

/** Oferta/respuesta SDP o candidato ICE entre dos navegadores. */
export interface RtcSignal {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface LobbyInfo {
  room: string;
  /** `voice`: está en el chat de voz (micrófono concedido, o sin él si `listen`). */
  /** `listen`: está en el chat de voz solo escuchando, sin micrófono. */
  /** `away`: se desconectó en plena partida y la IA juega por él. */
  /** `idle`: con `away`, pero sigue conectado: dejó de mover a tiempo. */
  /** `color`: índice de PLAYER_COLORS de su ficha. */
  players: { name: string; connected: boolean; voice: boolean; listen?: boolean; bot?: boolean; away?: boolean; idle?: boolean; ai?: 'easy' | 'normal' | 'hard'; color: number }[];
  host: number;
  /** No sale en la lista de salas abiertas (solo se entra con el código). */
  private?: boolean;
  /** Máximo de jugadores (personas e IA) que admite la sala. */
  max: number;
}

/** Sala abierta en la portada (GET /api/rooms): aún no ha empezado, tiene sitio y alguien la atiende. */
export interface OpenRoom { room: string; host: string; players: number; max: number; /** Hay alguien conectado ahora mismo. */ live?: boolean; /** Minutos que lleva esperando. */ waitingMin?: number }

export type ServerMsg =
  | { t: 'lobby'; lobby: LobbyInfo; you: number }
  | { t: 'state'; state: GameState; lobby: LobbyInfo; you: number }
  | { t: 'rtc'; from: number; data: RtcSignal }
  | { t: 'chat'; msg: ChatMsg }
  | { t: 'chatHistory'; messages: ChatMsg[] }
  | { t: 'react'; from: number; emoji: string }
  /** Servidores STUN/TURN (con credenciales temporales) para el chat de voz. */
  | { t: 'ice'; servers: RTCIceServerInfo[] }
  | { t: 'error'; error: string };

/** Como RTCIceServer (que no existe en Node). */
export interface RTCIceServerInfo { urls: string | string[]; username?: string; credential?: string }

export const WS_PATH = '/ws';
