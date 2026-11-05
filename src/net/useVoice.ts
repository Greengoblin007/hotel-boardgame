import { useCallback, useEffect, useRef, useState } from 'react';
import { duckMusic } from '../ui/music';
import type { useOnline } from './useOnline';
import { VoiceMesh, type VoiceSnapshot } from './voice';

const EMPTY: VoiceSnapshot = { mic: 'off', muted: false, speaking: {}, peerMuted: {}, connected: {} };

export interface VoiceUi {
  snap: VoiceSnapshot;
  /** Jugadores (asientos) que están en el chat de voz (hablando o solo escuchando). */
  inVoice: number[];
  /** De ellos, los que solo escuchan (sin micrófono). */
  listeners: number[];
  toggleMute: () => void;
  /** Bandas de la voz de un jugador (0..1), para animar sus ondas. */
  bands: (id: number, n: number) => number[];
  togglePeer: (id: number) => void;
  /** Entrar en el chat de voz (pide el micrófono); también sirve para reintentar. */
  join: () => void;
  /** Entrar solo a escuchar, sin micrófono (no pide ningún permiso). */
  listen: () => void;
  /** Salir del chat de voz (sin salir de la sala). */
  leave: () => void;
}

/** En esta pestaña ya se entró al chat de voz de esta sala (y cómo): al recargar o reconectar
 *  se vuelve a entrar igual (el permiso ya está dado, no sale ningún aviso). */
const VOICE_ROOM_KEY = 'hotel.voiceRoom';
type Mode = 'talk' | 'listen';
const joinedHere = (room: string): Mode | null => {
  try {
    const [r, m] = (sessionStorage.getItem(VOICE_ROOM_KEY) ?? '').split('|');
    return r === room ? (m === 'listen' ? 'listen' : 'talk') : null;
  } catch { return null; }
};
const remember = (room: string | null, mode?: Mode) => {
  try { if (room) sessionStorage.setItem(VOICE_ROOM_KEY, `${room}|${mode}`); else sessionStorage.removeItem(VOICE_ROOM_KEY); } catch { /* sin almacenamiento */ }
};

/** Chat de voz de la sala online. No se pide el micrófono hasta que uno entra a propósito
 *  (botón del micrófono): un aviso de permisos nada más llegar echaba para atrás. */
export function useVoice(online: ReturnType<typeof useOnline>): VoiceUi | null {
  const [snap, setSnap] = useState<VoiceSnapshot>(EMPTY);
  const mesh = useRef<VoiceMesh | null>(null);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const room = online.lobby?.room;
  const bands = useCallback((id: number, n: number) => mesh.current?.bands(id, n) ?? new Array<number>(n).fill(0), []);
  const you = online.you;

  const join = useCallback(() => {
    const m = mesh.current, r = onlineRef.current.lobby?.room;
    if (!m || !r) return;
    remember(r, 'talk');
    void m.start().then((ok) => { if (ok) onlineRef.current.setVoice(true); });
  }, []);
  const listen = useCallback(() => {
    const m = mesh.current, r = onlineRef.current.lobby?.room;
    if (!m || !r) return;
    remember(r, 'listen');
    if (m.listen()) onlineRef.current.setVoice(true, true);
  }, []);
  const leave = useCallback(() => {
    remember(null);
    mesh.current?.off();
    onlineRef.current.setVoice(false);
  }, []);

  // Al entrar en una sala: preparar la voz (sin pedir el micrófono, salvo que ya se entrara).
  useEffect(() => {
    if (!room || you < 0) return;
    const o = onlineRef.current;
    const m = new VoiceMesh(you, (to, data) => onlineRef.current.sendRtc(to, data), setSnap);
    mesh.current = m;
    if (import.meta.env.DEV) (window as unknown as { __hotelVoice: VoiceMesh }).__hotelVoice = m; // para depurar
    o.onRtc((from, data) => { void m.handle(from, data); });
    const mode = joinedHere(room);
    if (mode === 'talk') void m.start().then((ok) => { if (ok) onlineRef.current.setVoice(true); });
    else if (mode === 'listen' && m.listen()) o.setVoice(true, true);
    return () => {
      onlineRef.current.onRtc(null);
      onlineRef.current.setVoice(false);
      m.stop();
      mesh.current = null;
      setSnap(EMPTY);
    };
  }, [room, you]);

  // Tras una reconexión, el servidor nos ha sacado del chat: volver a apuntarse en cuanto la
  // sala dice que no estamos (antes de volver a entrar en ella el aviso se perdería).
  const listed = !!online.lobby?.players[you]?.voice;
  useEffect(() => {
    if (online.connected && (snap.mic === 'on' || snap.mic === 'listen') && online.lobby && !listed) online.setVoice(true, snap.mic === 'listen');
  }, [online.connected, snap.mic, listed, !!online.lobby]); // eslint-disable-line react-hooks/exhaustive-deps

  const inVoice = (online.lobby?.players ?? [])
    .map((p, i) => (p.voice && p.connected ? i : -1))
    .filter((i) => i >= 0);
  const listeners = inVoice.filter((i) => online.lobby?.players[i]?.listen);
  const key = `${inVoice.join(',')}/${listeners.join(',')}`;
  useEffect(() => { mesh.current?.sync(inVoice, listeners); }, [key, snap.mic]); // eslint-disable-line react-hooks/exhaustive-deps

  // La música baja mientras habla otro jugador.
  const othersTalking = Object.entries(snap.speaking).some(([id, v]) => v && Number(id) !== you);
  useEffect(() => duckMusic(othersTalking), [othersTalking]);
  useEffect(() => () => duckMusic(false), []);

  if (!room) return null;
  return {
    snap,
    inVoice,
    listeners,
    bands,
    toggleMute: () => mesh.current?.setMuted(!snap.muted),
    togglePeer: (id) => mesh.current?.setPeerMuted(id, !snap.peerMuted[id]),
    join,
    listen,
    leave,
  };
}
