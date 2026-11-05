import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, GameState } from '../game/engine';
import { preferredColor, savePreferredColor } from '../ui/ColorPicker';
import { bi, type Lang } from '../game/i18n';
import { setIceServers } from './voice';
import { WS_PATH, type ChatMsg, type ClientMsg, type LobbyInfo, type RtcSignal, type ServerMsg } from './protocol';

const TOKEN_KEY = 'hotel.token';
const ROOM_KEY = 'hotel.room';
/** El último nombre con el que se jugó online (sigue aunque se salga de la sala). */
const NAME_KEY = 'hotel.onlineName';
/** Cuándo dio señales de vida por última vez la pestaña que está en la sala. */
const ALIVE_KEY = 'hotel.roomAlive';
/** Cada cuánto da señales de vida; y a partir de cuánto sin ellas se da por cerrada. */
const ALIVE_MS = 5000;
const DEAD_MS = 15_000;

/**
 * Identificador del jugador para reconectar a su sitio. Va por pestaña (sessionStorage):
 * al recargar se conserva, pero dos pestañas son dos jugadores distintos (útil para probar).
 */
function token(): string {
  try {
    let t = sessionStorage.getItem(TOKEN_KEY);
    if (!t) { t = crypto.randomUUID(); sessionStorage.setItem(TOKEN_KEY, t); }
    return t;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * Última sala en la que se jugó (con su identificador, para recuperar el sitio aunque se cierre la
 * pestaña). `left`: se salió al menú a propósito (no se vuelve solo).
 */
export interface SavedRoom { room: string; name: string; token?: string; left?: boolean }

export function savedRoom(): SavedRoom | null {
  try {
    const r = JSON.parse(localStorage.getItem(ROOM_KEY) ?? 'null');
    // Lo guardado puede estar corrupto o ser de otra versión: si no tiene la forma esperada, nada.
    return r && typeof r.room === 'string' && typeof r.name === 'string' && (r.token === undefined || typeof r.token === 'string') ? r : null;
  } catch { return null; }
}

/** El nombre de la última vez online (o '' si nunca). */
export function lastOnlineName(): string {
  try { return savedRoom()?.name || localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
}

/** ¿Esta pestaña ya estaba en esa sala? (al recargar la página se vuelve sola). */
export function sameTab(saved: SavedRoom | null): boolean {
  try { return !!saved?.token && sessionStorage.getItem(TOKEN_KEY) === saved.token; } catch { return false; }
}

/**
 * ¿Se vuelve sola a la sala desde una pestaña nueva? Sí si la pestaña que estaba en ella ya no da
 * señales de vida (el móvil la cerró, o se cerró sin salir) y no se salió al menú a propósito.
 * Si sigue abierta (otra pestaña jugando), no: se le quitaría el asiento.
 */
export function orphaned(saved: SavedRoom | null): boolean {
  if (!saved?.token || saved.left) return false;
  try { return Date.now() - Number(localStorage.getItem(ALIVE_KEY) ?? 0) > DEAD_MS; } catch { return false; }
}

export interface Reaction { id: number; from: number; emoji: string }

export function useOnline() {
  const ws = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [you, setYou] = useState(-1);
  const [error, setErrorText] = useState<string | null>(null);
  /** Número del último error: el mismo texto dos veces vuelve a mostrarse. */
  const [errorId, setErrorId] = useState(0);
  const setError = useCallback((e: string | null) => { setErrorText(e); if (e) setErrorId((n) => n + 1); }, []);
  /** Momento del último «empezar» / «revancha» (un doble clic no manda dos). */
  const lastControl = useRef(0);
  /** Chat de la sala (temporal: solo en memoria, se pierde al salir). */
  const [chat, setChat] = useState<ChatMsg[]>([]);
  /** Jugadores silenciados (por nombre: los asientos se renumeran en la sala de espera). */
  const [muted, setMuted] = useState<string[]>([]);
  /** Reacciones recibidas (las últimas; cada una con un id para animarla una vez). */
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const reactionId = useRef(0);
  const pending = useRef<ClientMsg | null>(null);
  /** Quien escucha la señalización de voz (lo registra useVoice). */
  const rtcHandler = useRef<((from: number, data: RtcSignal) => void) | null>(null);

  const open = useCallback((first: ClientMsg) => {
    // (1000: la conexión vieja se deja a propósito; si se reconecta a la misma sala, el
    // asiento ya ha pasado a la nueva y el cierre no lo toca.)
    ws.current?.close(1000);
    setError(null);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${proto}://${location.host}${WS_PATH}`);
    ws.current = socket;
    pending.current = first;
    socket.onopen = () => {
      setConnected(true);
      if (pending.current) socket.send(JSON.stringify(pending.current));
    };
    socket.onclose = (ev) => {
      if (ws.current !== socket) return;
      // 4001: la partida se ha abierto en otra pestaña con la misma sesión: esta no reconecta.
      // La pantalla deja la partida (si no, se quedaba a la vista, con botones que no hacían nada).
      if (ev.code === 4001) {
        pending.current = null;
        setLobby(null); setState(null); setChat([]);
        setError(bi('Has abierto esta partida en otra pestaña: sigue allí.', 'You opened this game in another tab: carry on there.'));
      }
      setConnected(false);
    };
    socket.onerror = () => setError(bi('No se puede conectar con el servidor', "Can't connect to the server"));
    socket.onmessage = (ev) => {
      const msg: ServerMsg = JSON.parse(ev.data);
      if (msg.t === 'error') {
        setError(msg.error);
        // La sala ya no existe (p. ej. se reinició el servidor) o se ha cerrado: dejar de intentarlo.
        if (msg.error.startsWith('No existe esa sala') || msg.error.startsWith('La sala se ha cerrado') || msg.error.startsWith('Te han echado')) {
          pending.current = null;
          setLobby(null); setState(null); setChat([]);
          try { localStorage.removeItem(ROOM_KEY); } catch { /* sin almacenamiento */ }
        }
        return;
      }
      if (msg.t === 'ice') { setIceServers(msg.servers); return; }
      if (msg.t === 'rtc') { rtcHandler.current?.(msg.from, msg.data); return; }
      if (msg.t === 'chat') { setChat((c) => [...c.slice(-199), msg.msg]); return; }
      if (msg.t === 'chatHistory') { setChat(msg.messages); return; }
      if (msg.t === 'react') { const id = ++reactionId.current; setReactions((r) => [...r.slice(-11), { id, from: msg.from, emoji: msg.emoji }]); return; }
      setErrorText(null);
      setLobby(msg.lobby);
      setYou(msg.you);
      try {
        const saved: SavedRoom = { room: msg.lobby.room, name: msg.lobby.players[msg.you].name, token: token() };
        localStorage.setItem(ROOM_KEY, JSON.stringify(saved));
        localStorage.setItem(NAME_KEY, saved.name);
      } catch { /* sin almacenamiento */ }
      if (msg.t === 'state') setState(msg.state);
      // A partir de aquí, si se cae la conexión, reconectar a la misma sala.
      pending.current = { t: 'join', room: msg.lobby.room, name: msg.lobby.players[msg.you].name, token: token() };
    };
  }, [setError]);

  // Reconexión automática: reintenta cada vez más espaciado (1,5 s → 8 s), y al momento
  // si vuelve la red o se vuelve a la pestaña.
  const [tries, setTries] = useState(0);
  useEffect(() => { if (connected) setTries(0); }, [connected]);
  useEffect(() => {
    if (connected || !pending.current || pending.current.t !== 'join' || !lobby) return;
    const retry = () => { if (pending.current && ws.current?.readyState !== WebSocket.CONNECTING) { open(pending.current); setTries((n) => n + 1); } };
    const t = setTimeout(retry, Math.min(8000, 1500 * 2 ** tries));
    const now = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', now);
    return () => { clearTimeout(t); window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', now); };
  }, [connected, lobby, open, tries]);

  useEffect(() => () => ws.current?.close(), []);

  // Señales de vida mientras se está en una sala (para que otra pestaña no le quite el asiento).
  const inRoom = !!lobby;
  useEffect(() => {
    if (!inRoom) return;
    const beat = () => { try { localStorage.setItem(ALIVE_KEY, String(Date.now())); } catch { /* sin almacenamiento */ } };
    beat();
    const t = setInterval(beat, ALIVE_MS);
    return () => clearInterval(t);
  }, [inRoom]);

  /** Manda un mensaje; false si no hay conexión (no se pierde en silencio: quien llama lo sabe). */
  const send = (m: ClientMsg): boolean => {
    if (ws.current?.readyState !== WebSocket.OPEN) return false;
    ws.current.send(JSON.stringify(m));
    return true;
  };
  const control = (m: ClientMsg) => {
    const now = Date.now();
    if (now - lastControl.current < 1500) return;
    lastControl.current = now;
    send(m);
  };

  return {
    connected, lobby, state, you, error, errorId, chat, reactions,
    react: (emoji: string) => send({ t: 'react', emoji }),
    sendChat: (text: string) => send({ t: 'chat', text }),
    // (Con el último color elegido en este navegador: si está libre, se lo queda.)
    create: (name: string, max?: number) => open({ t: 'create', name, token: token(), max, color: preferredColor() }),
    join: (room: string, name: string) => open({ t: 'join', room, name, token: token(), color: preferredColor() }),
    /** Color de tu ficha (o, si eres el anfitrión, el de una IA: `seat`). Solo colores libres. */
    setColor: (color: number, seat?: number) => { if (seat === undefined) savePreferredColor(color); send({ t: 'color', color, seat }); },
    /** Vuelve a la última sala con el mismo identificador (aunque sea otra pestaña). */
    rejoin: (saved: SavedRoom) => {
      try { if (saved.token) sessionStorage.setItem(TOKEN_KEY, saved.token); } catch { /* sin almacenamiento */ }
      open({ t: 'join', room: saved.room, name: saved.name, token: saved.token ?? token() });
    },
    start: () => control({ t: 'start' }),
    /** Añade una IA (con nombre de robot en el idioma de quien la añade). */
    addBot: (lang: Lang) => send({ t: 'addBot', lang }),
    removeBot: (seat: number) => send({ t: 'removeBot', seat }),
    /** Vuelve a jugar (la IA jugaba por ti porque no movías a tiempo). */
    back: () => send({ t: 'back' }),
    /** Echa a una persona de la sala de espera (solo el anfitrión). */
    kick: (seat: number) => send({ t: 'kick', seat }),
    /** Nombres silenciados en este navegador: no se ven sus mensajes ni sus reacciones. */
    muted,
    toggleMute: (name: string) => setMuted((m) => (m.includes(name) ? m.filter((x) => x !== name) : [...m, name])),
    botLevel: (seat: number, level: 'easy' | 'normal' | 'hard') => send({ t: 'botLevel', seat, level }),
    /** Oculta la sala de la lista de salas abiertas (o la vuelve a mostrar). */
    setPrivate: (on: boolean) => send({ t: 'private', on }),
    /** Máximo de jugadores de la sala (solo el anfitrión, antes de empezar). */
    setMax: (max: number) => send({ t: 'maxPlayers', max }),
    rematch: () => control({ t: 'rematch' }),
    act: (action: Action) => send({ t: 'action', action }),
    /** Chat de voz: presencia, señalización y suscripción a la señalización entrante. */
    setVoice: (on: boolean, listen = false) => send({ t: 'voice', on, listen }),
    sendRtc: (to: number, data: RtcSignal) => send({ t: 'rtc', to, data }),
    onRtc: (f: ((from: number, data: RtcSignal) => void) | null) => { rtcHandler.current = f; },
    /** Abandona la partida (la IA ocupa el asiento) y sale de la sala. */
    resign: (): boolean => {
      if (!send({ t: 'resign' })) { setError(bi('Sin conexión: espera a que se reconecte para abandonar.', 'No connection: wait until it reconnects to leave.')); return false; }
      pending.current = null;
      setLobby(null); setState(null); setChat([]);
      try { localStorage.removeItem(ROOM_KEY); } catch { /* sin almacenamiento */ }
      return true;
    },
    leave: () => {
      pending.current = null;
      ws.current?.close(1000, 'leave'); // 1000: se va a propósito (el servidor libera el asiento ya)
      setLobby(null); setState(null); setChat([]); setReactions([]); setYou(-1); setErrorText(null);
      // En plena partida se guarda la sala: desde el menú se puede volver al mismo asiento (con
      // el botón: se ha salido a propósito, así que no se vuelve solo).
      const playing = !!state && state.phase.t !== 'over';
      try {
        const saved = savedRoom();
        if (!playing) localStorage.removeItem(ROOM_KEY);
        else if (saved) localStorage.setItem(ROOM_KEY, JSON.stringify({ ...saved, left: true }));
        localStorage.removeItem(ALIVE_KEY);
      } catch { /* sin almacenamiento */ }
    },
  };
}
