import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { L, tr } from './i18n';
import { PHONE_PORTRAIT } from './useMedia';

/** Por debajo de este alto el registro no se lee (unas tres líneas): se pliega. */
const MIN_READABLE = 70;

/**
 * El hueco del registro (y, online, del chat) al pie de la columna. Si le queda tan poco alto
 * que no se lee (un portátil con 3-4 jugadores), se pliega en una franja con la última jugada
 * y un botón; al pulsarlo, el registro entero se despliega hacia arriba, por encima de las
 * fichas de los jugadores. Lo de dentro sigue montado (el chat no pierde lo que escribías).
 */
/** Un mensaje del chat para la burbuja: quién (con su color) y qué dice. */
export type ChatNote = { key: string; who: string; color?: string; text: string };

/** Lo que dura la burbuja de un mensaje nuevo. */
const NOTE_MS = 6000;

export function LogDock({ log, chat, chatCount = 0, lastChat = null, children }: {
  log: string[];
  chat: boolean;
  /** Mensajes del chat (online): plegado y cerrado, el botón avisa de los que no has visto. */
  chatCount?: number;
  /** El último mensaje de otro (online): plegado y cerrado, sale unos segundos en una burbuja. */
  lastChat?: ChatNote | null;
  children: React.ReactNode;
}) {
  const dock = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const [open, setOpen] = useState(false);
  // Abierto, se coloca en la pantalla justo encima de la franja (y del ancho de la columna):
  // así sale en su sitio aunque la columna tenga scroll (móvil en horizontal).
  const [box, setBox] = useState<React.CSSProperties | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) { setBox(null); return; }
    const place = () => {
      const sideEl = dock.current?.closest('.side');
      const st = strip.current?.getBoundingClientRect();
      const side = sideEl?.getBoundingClientRect();
      if (!st || !side || !sideEl) return;
      // (En pantallas muy altas la columna va con zoom: lo medido sale ya ampliado.)
      const z = parseFloat(getComputedStyle(sideEl).zoom) || 1;
      const top = Math.max(side.top, 8, st.top - 8 - 420 * z);
      setBox({ left: side.left / z, width: side.width / z, top: top / z, height: (st.top - 8 - top) / z });
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [open]);

  useLayoutEffect(() => {
    const el = dock.current;
    if (!el) return;
    const phone = matchMedia(PHONE_PORTRAIT);
    const check = () => setFolded(!phone.matches && el.clientHeight < MIN_READABLE);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    phone.addEventListener('change', check);
    return () => { ro.disconnect(); phone.removeEventListener('change', check); };
  }, []);
  useEffect(() => { if (!folded) setOpen(false); }, [folded]);

  // Abierto: se cierra con Esc o tocando fuera.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const down = (e: PointerEvent) => { if (!dock.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('keydown', key);
    addEventListener('pointerdown', down);
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', down); };
  }, [open]);

  const seen = useRef(chatCount);
  if (!folded || open) seen.current = chatCount;
  const unread = Math.max(0, chatCount - seen.current);

  // Mensaje nuevo con el chat plegado: burbuja encima de la franja (se va sola o al abrir).
  const [note, setNote] = useState<ChatNote | null>(null);
  const noteKey = useRef(lastChat?.key);
  useEffect(() => {
    if (!lastChat || lastChat.key === noteKey.current) return;
    noteKey.current = lastChat.key;
    if (!folded || open) return;
    setNote(lastChat);
    const t = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [lastChat?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open || !folded) setNote(null); }, [open, folded]);

  const last = log[log.length - 1];
  const label = chat ? tr('Registro y chat', 'Log and chat') : tr('Ver registro', 'Show log');
  return (
    <div ref={dock} className={`log-dock${folded ? ' folded' : ''}${open ? ' open' : ''}`}>
      {folded && note && (
        <button key={note.key} className="chat-note" onClick={() => setOpen(true)} title={tr('Abrir el chat', 'Open the chat')}>
          <b style={{ color: note.color }}>{note.who}</b> {note.text}
        </button>
      )}
      {folded && (
        <div ref={strip} className="log-strip panel">
          <span className="log-strip-last">{last ? L(last) : ''}</span>
          <button className="log-strip-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? tr('Cerrar', 'Close') : label}
            {!open && unread > 0 && <span className="log-strip-unread">💬 {unread}</span>} {open ? '▼' : '▲'}
          </button>
        </div>
      )}
      <div className="log-dock-body" style={open && box ? box : undefined}>{children}</div>
    </div>
  );
}
