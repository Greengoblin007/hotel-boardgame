import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OpenRoom } from '../net/protocol';
import { tr } from './i18n';
import { Icon } from './Icon';
import { overlayRoot } from './overlays';
import { sfx } from './sound';
import { presenceId } from './presence';
import { useDialog } from './useDialog';

/** Cuánto se queda a la vista el aviso de sala nueva. */
const NOTICE_MS = 20_000;

const POLL_MS = 5000;

/** Salas que se ven en la tarjeta; las demás, en «Ver las N salas» (así la portada mide lo mismo
 *  con 3 salas que con 300, y en el móvil no hay una lista con scroll dentro de la página). */
const SHOWN = 4;

/** Lo que pasa ahora mismo (/api/live). Una sola consulta periódica para todos los que lo enseñan. */
type Live = { games: number; players: number; local?: number; others?: number };
let live: Live | null = null;
const liveSubs = new Set<(l: Live | null) => void>();
/** Hay una ronda de consultas en marcha (como mucho una a la vez). */
let polling = false;
async function pollLive() {
  try {
    const r = await fetch(`/api/live?s=${presenceId()}`, { cache: 'no-store' });
    // (Un servidor viejo sin /api/live: no se dice nada.)
    if (r.ok) { live = await r.json().catch(() => null); liveSubs.forEach((f) => f(live)); }
  } catch { /* sin conexión: se reintenta */ }
  if (liveSubs.size) setTimeout(pollLive, document.hidden ? POLL_MS * 3 : POLL_MS);
  else polling = false;
}
function useLiveNow() {
  const [l, setL] = useState(live);
  useEffect(() => {
    liveSubs.add(setL);
    if (!polling) { polling = true; void pollLive(); }
    return () => { liveSubs.delete(setL); };
  }, []);
  return l;
}

/** «Ahora mismo» con un punto verde; si no hay nada que decir, nada (un «0» echa para atrás). */
function LiveLine({ parts, className = '' }: { parts: (string | false)[]; className?: string }) {
  const text = parts.filter(Boolean).join(' · ');
  return text ? <p className={`live-now ${className}`}><span className="live-dot" aria-hidden />{text}</p> : null;
}

/** Gente con la web abierta ahora mismo aparte de quien mira, para lo alto de la portada. */
export function WebNow() {
  const n = useLiveNow()?.others ?? 0;
  return <LiveLine className="web-now" parts={[n > 0 && (n === 1 ? tr('1 persona más en la web ahora', '1 other person on the site now') : tr('{n} personas más en la web ahora', '{n} other people on the site now', { n }))]} />;
}

/** Partidas locales que se están jugando ahora mismo, para el panel de partida local. */
export function LocalNow() {
  const l = useLiveNow();
  const n = l?.local ?? 0;
  return <LiveLine parts={[n > 0 && (n === 1 ? tr('1 partida local', '1 local game') : tr('{n} partidas locales', '{n} local games', { n }))]} />;
}

/**
 * Salas online abiertas (sin empezar, con sitio y no privadas), para unirse con un clic.
 * Se refresca cada pocos segundos mientras está a la vista.
 */
export function OpenRooms({ onPick, selected, notify = false }: { onPick: (room: string) => void; selected?: string; notify?: boolean }) {
  const [list, setList] = useState<OpenRoom[] | null>(null);
  /** Aviso de sala nueva (solo en la portada): con poca gente online, así coinciden dos personas. */
  const [fresh, setFresh] = useState<OpenRoom | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const live = useLiveNow();
  /** La lista completa, abierta. */
  const [all, setAll] = useState(false);
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch('/api/rooms', { cache: 'no-store' });
        if (r.ok && !stop) {
          const rooms: OpenRoom[] = await r.json();
          setList(rooms);
          // (Las que ya estaban al entrar no se avisan: solo las que se abren mientras se mira.)
          const nu = seen.current && rooms.find((x) => x.live && !seen.current!.has(x.room));
          if (notify && nu) { setFresh(nu); sfx.join(); }
          seen.current = new Set([...(seen.current ?? []), ...rooms.map((x) => x.room)]);
        }
      } catch { /* sin conexión: se reintenta */ }
      if (!stop) t = setTimeout(load, document.hidden ? POLL_MS * 3 : POLL_MS);
    };
    void load();
    return () => { stop = true; clearTimeout(t); };
  }, []);
  // El aviso se va solo al rato, o al desaparecer la sala (se llenó o empezó).
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  useEffect(() => { if (fresh && list && !list.some((x) => x.room === fresh.room)) setFresh(null); }, [list, fresh]);
  // Con la pestaña en segundo plano, también en el título («🛎️ Sala nueva · Hotel»).
  useEffect(() => {
    if (!fresh || !document.hidden) return;
    const old = document.title;
    document.title = `🛎️ ${tr('Sala nueva', 'New room')} · ${old}`;
    const back = () => { if (!document.hidden) { document.title = old; document.removeEventListener('visibilitychange', back); } };
    document.addEventListener('visibilitychange', back);
    return () => { document.title = old; document.removeEventListener('visibilitychange', back); };
  }, [fresh]);
  if (list === null) return null;
  // (La elegida en la lista completa también se ve en la tarjeta, en lugar de la última.)
  const top = list.slice(0, SHOWN);
  const pick = selected && !top.some((r) => r.room === selected) && list.find((r) => r.room === selected);
  const shown = pick ? [...top.slice(0, SHOWN - 1), pick] : top;
  const notice = fresh && createPortal(
    <div className="room-notice" role="status">
      <span className="room-notice-bell" aria-hidden>🛎️</span>
      <span className="room-notice-text">{tr('{who} ha abierto una sala', '{who} has opened a room', { who: fresh.host })} <small>👥 {fresh.players}/{fresh.max}</small></span>
      <button className="room-notice-join" onClick={() => { setFresh(null); onPick(fresh.room); }}>{tr('Unirse', 'Join')} →</button>
      <button className="icon-btn room-notice-close" onClick={() => setFresh(null)} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" size={14} /></button>
    </div>,
    overlayRoot(),
  );
  return (
    <div className="open-rooms">
      {notice}
      {/* Ahora mismo, online (las partidas locales van en su panel: LocalNow). */}
      {live && (
        <LiveLine parts={[
          live.games > 0 && (live.games === 1 ? tr('1 partida en curso', '1 game in progress') : tr('{n} partidas en curso', '{n} games in progress', { n: live.games })),
          live.players > 0 && (live.players === 1 ? tr('1 jugador conectado', '1 player online') : tr('{n} jugadores conectados', '{n} players online', { n: live.players })),
        ]} />
      )}
      <h3>{tr('Salas abiertas', 'Open rooms')}{list.length > 0 && <span className="open-rooms-n"> ({list.length})</span>}</h3>
      {list.length === 0
        ? <p className="open-rooms-empty">{tr('Ahora mismo no hay ninguna: crea tú una.', 'There are none right now: create one.')}</p>
        : <RoomList rooms={shown} selected={selected} onPick={onPick} />}
      {list.length > SHOWN && (
        <button className="open-rooms-all" onClick={() => setAll(true)}>{tr('Ver las {n} salas', 'See all {n} rooms', { n: list.length })} →</button>
      )}
      {all && <RoomsModal rooms={list} selected={selected} onPick={(r) => { setAll(false); onPick(r); }} onClose={() => setAll(false)} />}
    </div>
  );
}

function RoomList({ rooms, selected, onPick }: { rooms: OpenRoom[]; selected?: string; onPick: (room: string) => void }) {
  return (
    <ul>
      {rooms.map((r) => (
        <li key={r.room}>
          <button className={r.room === selected ? 'selected' : ''} onClick={() => onPick(r.room)}
            title={tr('Unirse a la sala {room}', 'Join room {room}', { room: r.room })}>
            <b className="code">{r.room}</b>
            <span className="host">{tr('de', 'by')} {r.host}{r.waitingMin !== undefined && <small> · {r.waitingMin < 1 ? tr('ahora', 'just now') : tr('hace {n} min', '{n} min ago', { n: r.waitingMin })}</small>}</span>
            <span className="count">👥 {r.players}/{r.max}</span>
            <span className="go">{tr('Unirse', 'Join')} →</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Todas las salas abiertas, cuando no caben en la tarjeta. Se sigue actualizando mientras está abierta. */
function RoomsModal({ rooms, selected, onPick, onClose }: { rooms: OpenRoom[]; selected?: string; onPick: (room: string) => void; onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  // (Fuera de la tarjeta: su desenfoque de fondo encerraría la ventana dentro de ella.)
  return createPortal(
    <div className="modal" onClick={onClose}>
      <div className="modal-box rooms open-rooms" ref={ref} role="dialog" aria-modal="true" aria-labelledby="rooms-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="rooms-title">🌐 {tr('Salas abiertas', 'Open rooms')} ({rooms.length})</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <RoomList rooms={rooms} selected={selected} onPick={onPick} />
      </div>
    </div>,
    overlayRoot(),
  );
}
