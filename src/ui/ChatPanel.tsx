import { ink } from './assets';
import { useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LEN, REACTIONS, type ChatMsg } from '../net/protocol';
import type { Reaction } from '../net/useOnline';
import { sfx } from './sound';
import { botName, L, tr } from './i18n';

export interface ChatUi {
  messages: ChatMsg[];
  send: (text: string) => void;
  /** Reacciones rápidas (solo en partida). */
  reactions?: Reaction[];
  react?: (emoji: string) => void;
  /** Jugadores silenciados (por nombre): sus mensajes no se ven. */
  muted?: string[];
  mute?: (name: string) => void;
}

/**
 * Chat temporal de la sala online. Los mensajes solo viven en la memoria del servidor
 * mientras dura la sala: al terminar la partida y salir todos, desaparecen.
 */
export function ChatPanel({ chat: all, players, me }: { chat: ChatUi; players: { name: string; color: string }[]; me: number | null }) {
  // Los mensajes de quien está silenciado, fuera (y sin su «pop»).
  const author = (m: ChatMsg) => m.name ?? players[m.from]?.name;
  const muted = all.muted ?? [];
  const chat = muted.length ? { ...all, messages: all.messages.filter((m) => m.from === -1 || m.from === me || !muted.includes(author(m) ?? '')) } : all;
  const [text, setText] = useState('');
  const count = useRef(chat.messages.length);
  // Al llegar un mensaje, baja hasta él… salvo que se esté leyendo algo más arriba.
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // Mensajes de otros sin ver porque se está leyendo más arriba: un botón «↓ N nuevos».
  const [below, setBelow] = useState(0);
  // Los que llegan con el panel ya abierto se iluminan un momento (los de antes, no).
  const since = useRef(chat.messages[chat.messages.length - 1]?.at ?? 0);
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);
  // Al escribir otro jugador: «pop», el aviso de abajo si no se ve y, con la pestaña en
  // segundo plano, el número de mensajes en el título («(2) Hotel»).
  useEffect(() => {
    const last = chat.messages[chat.messages.length - 1];
    if (chat.messages.length > count.current && last && last.from !== me && last.from !== -1) {
      sfx.chat();
      if (!stick.current) setBelow((n) => n + 1);
      unseenInTitle();
    }
    count.current = chat.messages.length;
  }, [chat.messages, me]);
  const toBottom = () => { const el = list.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); };
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    chat.send(t);
    setText('');
  };
  return (
    <div className="panel chat">
      <div className="chat-list" ref={list} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; if (stick.current) setBelow(0); }}>
        {muted.length > 0 && (
          <div className="chat-muted">
            🔇 {tr('Silenciado:', 'Muted:')} {muted.map((n) => (
              <button key={n} type="button" onClick={() => all.mute?.(n)} title={tr('Volver a ver sus mensajes', 'Show their messages again')}>{botName(n)} ✕</button>
            ))}
          </div>
        )}
        {chat.messages.length === 0 && <div className="chat-empty">{tr('Chat de la partida: se borra al terminar.', 'Game chat: deleted when the game ends.')}</div>}
        {chat.messages.map((m, i) => {
          const p = m.from >= 0 ? players[m.from] : undefined;
          if (m.from === -1) return <div key={`${m.at}-${i}`} className="chat-msg system">{L(m.text)}</div>;
          return (
            <div key={`${m.at}-${i}`} className={`chat-msg${m.from === me ? ' mine' : m.at > since.current ? ' fresh' : ''}`}>
              <b style={{ color: ink(p?.color) ?? 'var(--muted)' }}>{m.name ? botName(m.name) : p?.name ?? '¿?'}</b>
              {all.mute && m.from !== me && author(m) && (
                <button type="button" className="chat-mute" onClick={() => all.mute!(author(m)!)}
                  title={tr('Silenciar a {who}', 'Mute {who}', { who: botName(author(m)!) })} aria-label={tr('Silenciar a {who}', 'Mute {who}', { who: botName(author(m)!) })}>🔇</button>
              )}
              {' '}{L(m.text)}
            </div>
          );
        })}
        {below > 0 && (
          <button type="button" className="chat-below" onClick={toBottom}>↓ {below === 1 ? tr('1 nuevo', '1 new') : tr('{n} nuevos', '{n} new', { n: below })}</button>
        )}
      </div>
      {chat.react && (
        <div className="reaction-bar">
          {REACTIONS.map((e) => <button key={e} type="button" onClick={() => chat.react!(e)} title={tr('Reaccionar', 'React')}>{e}</button>)}
        </div>
      )}
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input value={text} maxLength={CHAT_MAX_LEN} placeholder={tr('Escribe un mensaje…', 'Type a message…')} onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={!text.trim()}>{tr('Enviar', 'Send')}</button>
      </form>
    </div>
  );
}

// Mensajes de otros llegados con la pestaña en segundo plano: «(N) Hotel» hasta volver a ella.
let unseen = 0;
let baseTitle = '';
function unseenInTitle() {
  if (!document.hidden) return;
  if (!unseen) {
    baseTitle = document.title;
    document.addEventListener('visibilitychange', function back() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      unseen = 0;
      document.title = baseTitle;
    });
  }
  unseen++;
  document.title = `(${unseen}) ${baseTitle}`;
}
