import { useEffect, useRef, useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, actorToMove, freeColor, apply, newGame, type Action, type GameState } from './game/engine';
import { decide, type AiLevel } from './game/ai';
import { AiLevelButton } from './ui/aiLevel';
import { animationMs } from './game/anim';
import { ghostMs } from './game/ghostPlan';
import { BOT_THINK_JITTER_MS, BOT_THINK_MS } from './ui/timing';
import { breakdown } from './game/wallet';
import { countLocalGame, setPresenceMode } from './ui/presence';
import { lastOnlineName, orphaned, sameTab, savedRoom, useOnline, type SavedRoom } from './net/useOnline';
import { GameScreen } from './ui/GameScreen';
import { SoundToggle } from './ui/SoundToggle';
import { LangSelect } from './ui/LangSelect';
import { MicBadge, VoiceButton, VoiceWave } from './ui/VoiceControls';
import { useVoice } from './net/useVoice';
import { ChatPanel } from './ui/ChatPanel';
import { InviteButton } from './ui/Invite';
import { LeaveGameButton } from './ui/LeaveGame';
import { bi } from './game/i18n';
import { HistoryModal } from './ui/HistoryModal';
import { FooterLinks } from './ui/FooterLinks';
import { FirstTime, markIntroSeen } from './ui/FirstTime';
import { MusicHint } from './ui/MusicHint';
import { Icon } from './ui/Icon';
import { sfx } from './ui/sound';
import { ColorPicker, preferredColor, savePreferredColor } from './ui/ColorPicker';
import { LocalNow, OpenRooms, WebNow } from './ui/OpenRooms';
import type { OpenRoom } from './net/protocol';
import { L, botName, getLang, tr, useLang } from './ui/i18n';
import { botNameIn, clashesWithBot, isBotName, randomBotName } from './game/botNames';

type Screen = 'menu' | 'local' | 'online';
/** Nombres de robot en el idioma de la interfaz. */
/** Nombre por defecto de cada asiento («Jugador 1» / «Player 1»). */
const defName = (i: number) => tr('Jugador {n}', 'Player {n}', { n: i + 1 });
/** Número de un nombre por defecto («Jugador 3» / «Player 3» → 3), o null. */
const defNumber = (n: string) => { const m = /^(?:Jugador|Player|Joueur|Spieler|Giocatore|Jogador) (\d+)$/.exec(n); return m ? Number(m[1]) : null; };
/** Nombre por defecto libre para el asiento i: «Jugador i+1» si nadie lo usa; si no, el primero libre. */
const freeDefName = (names: string[], i = names.length) => {
  if (!names.some((n) => defNumber(n) === i + 1)) return defName(i);
  let k = 0;
  while (names.some((n) => defNumber(n) === k + 1)) k++;
  return defName(k);
};
/** Nombre de robot libre para el asiento i (el suyo si nadie lo usa; si no, otro que no esté repetido). */
/** Nombre de robot al azar entre los libres (si no, «IA 3»). */
const freeBotName = (names: string[], i = names.length) => randomBotName(getLang(), names) ?? `${tr('IA', 'AI')} ${i + 1}`;
/** Nombres únicos: si dos coinciden, el segundo lleva un número (el historial los distingue). */
const uniqueNames = (names: string[]) => names.map((n, i) => {
  const same = names.slice(0, i).filter((x) => x.toLowerCase() === n.toLowerCase()).length;
  return same ? `${n.slice(0, 10)} ${same + 1}` : n;
});
const SAVE_KEY = 'hotel.local';

function loadLocal(): GameState | null {
  try {
    const G: GameState | null = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    // Lo guardado puede estar corrupto o ser de otra versión: sin la forma mínima, no hay partida.
    if (!G || typeof G !== 'object' || typeof G.phase?.t !== 'string' || !Array.isArray(G.players) || G.players.length < MIN_PLAYERS
      || !G.hotels || typeof G.hotels !== 'object' || !Array.isArray(G.log)) return null;
    // Partidas guardadas antes de que hubiera billetes: se reparten según el total.
    G?.players.forEach((p) => { p.notes ??= breakdown(p.cash); });
    // Partidas de antes del historial: se les da un identificador.
    if (G) G.id ??= `old-${Date.now().toString(36)}`;
    return G;
  } catch {
    return null;
  }
}

export function App() {
  useLang(); // al cambiar de idioma se vuelve a pintar todo
  const [screen, setScreen] = useState<Screen>('menu');
  /** Sala elegida en la lista de salas abiertas de la portada. */
  const [picked, setPicked] = useState<string | null>(null);
  /** «Jugar online ya»: el nombre (si ya se sabe) o '' (se pregunta); null, la pantalla online de siempre. */
  const [quick, setQuick] = useState<string | null>(null);
  const [local, setLocal] = useState<GameState | null>(null);
  // (Para el contador de uso anónimo: en qué pantalla está. Una partida local terminada ya no
  // cuenta como «jugando»: se avisa en cuanto acaba, no a los minutos.)
  const localOver = local?.phase.t === 'over';
  useEffect(() => setPresenceMode(screen === 'local' && !localOver ? 'local' : screen === 'online' ? 'online' : 'menu'), [screen, localOver]);
  const online = useOnline();
  useJoinChime(online);
  // Al recargar la página en plena partida online (o abrirla de nuevo si el móvil cerró la pestaña),
  // se vuelve sola a la sala; con un
  // enlace de invitación (?sala=ABCD), se abre la pantalla online con el código puesto.
  const [invited] = useState(() => new URLSearchParams(location.search).get('sala')?.toUpperCase().slice(0, 4) ?? null);
  useEffect(() => {
    const saved = savedRoom();
    // Enlace para recuperar un asiento (?sala=ABCD&asiento=identificador): al cambiar la dirección
    // del túnel, el navegador pierde el identificador guardado y así se vuelve al mismo sitio.
    const seat = new URLSearchParams(location.search).get('asiento');
    if (invited && seat) {
      history.replaceState(null, '', location.pathname);
      setScreen('online'); online.rejoin({ room: invited, name: '', token: seat });
      return;
    }
    if (invited) {
      history.replaceState(null, '', location.pathname);
      if (saved && saved.room === invited && saved.token) { setScreen('online'); online.rejoin(saved); return; }
      setScreen('online');
      return;
    }
    // Se vuelve sola al recargar, y también desde una pestaña nueva si la que estaba en la sala
    // ya no existe (el móvil la cerró al bloquearse); si se salió al menú a propósito, no.
    if (saved && !saved.left && (sameTab(saved) || orphaned(saved))) { setScreen('online'); online.rejoin(saved); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (screen === 'local' && local) return <LocalGame initial={local} onExit={() => setScreen('menu')} />;
  if (screen === 'online') return <OnlineGame online={online} invited={picked ?? invited} picked={!!picked} quick={quick} onExit={() => { online.leave(); setQuick(null); setScreen('menu'); }} />;

  return (
    <Menu
      onLocal={(names, bots, levels, colors) => { setLocal(newGame(names, { bots, levels, colors })); setScreen('local'); countLocalGame(); }}
      onContinue={() => { setLocal(loadLocal()); setScreen('local'); }}
      onOnline={(room) => { setPicked(room ?? null); setQuick(null); setScreen('online'); }}
      onQuickOnline={(name) => { setPicked(null); setQuick(name); setScreen('online'); }}
      onRejoin={(saved) => { setScreen('online'); online.rejoin(saved); }}
    />
  );
}

/** En la sala de espera online, un timbre cuando entra alguien (o vuelve tras desconectarse). */
function useJoinChime(online: ReturnType<typeof useOnline>) {
  const prev = useRef<{ room: string; n: number } | null>(null);
  const lobby = online.lobby;
  const n = lobby ? lobby.players.filter((p) => !p.bot && p.connected).length : 0;
  useEffect(() => {
    if (!lobby) { prev.current = null; return; }
    const p = prev.current;
    // (Al entrar uno mismo en la sala no suena: solo cuando crece la que ya se veía.)
    if (p && p.room === lobby.room && n > p.n && !online.state) sfx.join();
    prev.current = { room: lobby.room, n };
  }, [lobby?.room, n]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Menu({ onLocal, onContinue, onOnline, onQuickOnline, onRejoin }: {
  onLocal: (names: string[], bots: number[], levels: Record<number, AiLevel>, colors: number[]) => void; onContinue: () => void; onOnline: (room?: string) => void; onQuickOnline: (name: string) => void; onRejoin: (saved: SavedRoom) => void;
}) {
  const lastRoom = savedRoom();
  const [history, setHistory] = useState(false);
  const [names, setNames] = useState(() => [defName(0), defName(1)]);
  // Al cambiar de idioma, los nombres por defecto cambian con él.
  const lang = useLang();
  useEffect(() => { setNames((ns) => ns.map((n) => { const k = defNumber(n); return k ? defName(k - 1) : botNameIn(n, lang); })); }, [lang]);
  // Asientos que juega la IA (se elige con el botón 🤖 de cada fila).
  const [bots, setBots] = useState<boolean[]>([false, false]);
  const [levels, setLevels] = useState<AiLevel[]>(['normal', 'normal']);
  // Color de cada fila (índices de PLAYER_COLORS, sin repetir). El primero, el último que eligió
  // quien usa este navegador. Al coger el color de otro, se intercambian.
  const [colors, setColors] = useState<number[]>(() => { const a = freeColor([], preferredColor()); return [a, freeColor([a])]; });
  const pickColor = (i: number, c: number) => {
    setColors((cs) => cs.map((x, j) => (j === i ? c : x === c ? cs[i] : x)));
    if (!bots[i]) savePreferredColor(c);
  };
  const saved = loadLocal();
  /** ¿Se puede empezar sin perder nada? (si hay una partida a medias, se pregunta) */
  const mayStart = () => {
    const ok = !(saved && saved.phase.t !== 'over' && !confirm(tr('Hay una partida guardada sin terminar. ¿Empezar una nueva y perderla?', 'There is an unfinished saved game. Start a new one and lose it?')));
    if (ok) markIntroSeen(); // («¿Primera vez?» ya no hace falta)
    return ok;
  };
  /** «Jugar ya»: tú (con tu nombre y tu color) contra una IA normal, sin tocar nada más. */
  const quickPlay = () => {
    if (!mayStart()) return;
    const me = !bots[0] && names[0].trim() && !clashesWithBot(names[0]) ? names[0].trim() : defName(0);
    const mine = colors[0];
    onLocal([me, freeBotName([me], 1)], [1], { 1: 'normal' }, [mine, freeColor([mine])]);
  };
  return (
    <LandingShell sub={tr('Construye hoteles, atrae huéspedes… y arruina a tus rivales.', 'Build hotels, attract guests… and bankrupt your rivals.')}>
      <div className="quick-start">
        <button className="big quick-play" onClick={quickPlay}><Icon name="play" size={16} /> {tr('Jugar ya contra la IA', 'Play now against the AI')}</button>
        <FirstTime />
      </div>
      <WebNow />
      <div className="menu-cards">
        <section className="panel landing-card">
          <h2><span className="card-icon"><Icon name="dice" size={20} /></span>{tr('Partida local', 'Local game')}</h2>
          <p>{tr('Todos en la misma pantalla, por turnos. Pulsa 🤖 para que un jugador lo lleve la IA.', 'Everyone on the same screen, taking turns. Press 🤖 to let the AI play a seat.')}</p>
          <LocalNow />
          {names.map((n, i) => (
            <div className="row" key={i}>
              <ColorPicker value={colors[i]} swap onPick={(c) => pickColor(i, c)}
                holder={(c) => { const j = colors.indexOf(c); return j >= 0 && j !== i ? names[j] || defName(j) : null; }} />
              <input value={n} maxLength={NAME_MAX} className={!bots[i] && clashesWithBot(n) ? 'bad' : undefined} aria-invalid={!bots[i] && clashesWithBot(n)}
                onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value : x)))} />
              <button
                className={`bot-toggle${bots[i] ? ' on' : ''}`}
                title={bots[i] ? tr('Lo juega la IA (pulsa para jugarlo tú)', 'Played by the AI (click to play it yourself)') : tr('Jugador humano (pulsa para que lo juegue la IA)', 'Human player (click to let the AI play)')}
                onClick={() => {
                  const on = !bots[i];
                  setBots((bs) => bs.map((b, j) => (j === i ? on : b)));
                  // Nombre de robot por defecto al pasar a IA (y de vuelta, si no se ha cambiado).
                  // (Cualquier nombre por defecto, no solo el de su fila: si no, al añadir jugadores tras pasar
                  // otro a IA, el nuevo se llamaba «Jugador 2» y seguía así aunque fuera una IA.)
                  setNames((ns) => ns.map((x, j) => {
                    if (j !== i) return x;
                    const others = ns.filter((_, k) => k !== i);
                    if (on && defNumber(x) !== null) return freeBotName(others, i);
                    if (!on && isBotName(x)) return freeDefName(others, i);
                    return x;
                  }));
                }}
              >
                {bots[i] ? '🤖' : '🙂'}
              </button>
              {bots[i] && <AiLevelButton level={levels[i] ?? 'normal'} onChange={(l) => setLevels((ls) => ls.map((x, j) => (j === i ? l : x)))} />}
              {names.length > MIN_PLAYERS && (
                <button onClick={() => { setNames(names.filter((_, j) => j !== i)); setBots(bots.filter((_, j) => j !== i)); setLevels(levels.filter((_, j) => j !== i)); setColors(colors.filter((_, j) => j !== i)); }} className="icon-btn" aria-label={tr('Quitar jugador', 'Remove player')} title={tr('Quitar jugador', 'Remove player')}><Icon name="close" size={16} /></button>
              )}
            </div>
          ))}
          {names.length < MAX_PLAYERS && (
            <div className="row add-row">
              <button onClick={() => { setNames([...names, freeDefName(names)]); setBots([...bots, false]); setLevels([...levels, 'normal']); setColors([...colors, freeColor(colors)]); }}>+ {tr('Añadir jugador', 'Add player')}</button>
              <button onClick={() => { setNames([...names, freeBotName(names)]); setBots([...bots, true]); setLevels([...levels, 'normal']); setColors([...colors, freeColor(colors)]); }}>+ {tr('Añadir IA', 'Add AI')} 🤖</button>
            </div>
          )}
          {/* Las personas no pueden llamarse como una IA (se confundirían y el registro las traduciría). */}
          {names.some((n, i) => !bots[i] && clashesWithBot(n)) && <p className="name-warn">⚠ {tr('Ese nombre es de una IA: elige otro', "That's an AI's name: choose another")}</p>}
          <button className="big" disabled={names.some((n, i) => !bots[i] && clashesWithBot(n))} onClick={() => !mayStart() ? undefined : onLocal(uniqueNames(names.map((n, i) => n.trim() || defName(i))), bots.flatMap((b, i) => (b ? [i] : [])), Object.fromEntries(levels.map((l, i) => [i, l])), colors)}>{tr('Empezar', 'Start')}</button>
          {saved && saved.phase.t !== 'over' && <button onClick={onContinue}>{tr('Continuar la partida guardada', 'Continue saved game')}</button>}
        </section>
        <section className="panel landing-card">
          <h2><span className="card-icon"><Icon name="globe" size={20} /></span>{tr('Partida online', 'Online game')}</h2>
          <p>{tr('Cada jugador desde su navegador: crea una sala, comparte el código y juega con amigos (si falta gente, la IA completa la mesa), con chat de texto y de voz.', 'Each player in their own browser: create a room, share the code and play with friends (the AI fills empty seats), with text and voice chat.')}</p>
          <OpenRooms onPick={onOnline} notify />
          <div className="online-actions">
            {/* Con el nombre de la última sala o, si no, el de la partida local (si no es el de por defecto). */}
            <button className="big" onClick={() => onQuickOnline(lastOnlineName() || (!bots[0] && defNumber(names[0].trim()) === null && !clashesWithBot(names[0]) ? names[0].trim() : ''))}>
              <Icon name="bolt" size={17} /> {tr('Jugar online ya', 'Play online now')}
            </button>
            <button className="big secondary" onClick={() => onOnline()}>{tr('Entrar', 'Enter')}</button>
          </div>
          {lastRoom?.token && (
            <button onClick={() => onRejoin(lastRoom)}>↩ {tr('Volver a la sala {room} como {who}', 'Back to room {room} as {who}', { room: lastRoom.room, who: lastRoom.name })}</button>
          )}
        </section>
      </div>
      <div className="landing-more">
        <button onClick={() => setHistory(true)}><Icon name="chart" size={17} /> {tr('Historial y estadísticas', 'History and stats')}</button>
      </div>
      {history && <HistoryModal onClose={() => setHistory(false)} />}
    </LandingShell>
  );
}

/**
 * Marco de las pantallas de portada (menú principal y pantallas online): tablero difuminado
 * de fondo, el título en letras doradas, sonido arriba a la derecha y el pie.
 * `title`: letras del rótulo (por defecto HOTEL; en la sala, su código).
 */
function LandingShell({ children, sub, title = 'HOTEL', kicker, compact = false }: {
  children: React.ReactNode; sub?: React.ReactNode; title?: string; kicker?: React.ReactNode; compact?: boolean;
}) {
  return (
    <div className={`landing${compact ? ' compact' : ''}`}>
      <div className="landing-bg" aria-hidden />
      <div className="menu-sound"><MusicHint /><LangSelect /><SoundToggle /></div>
      <header className="hero">
        {kicker && <p className="hero-kicker">{kicker}</p>}
        {/* Cada letra por separado, para que entren una tras otra. */}
        <h1 className="hero-title" aria-label={title}>
          {title.split('').map((c, i) => <span key={`${title}-${i}`} style={{ animationDelay: `${0.08 * i}s` }}>{c}</span>)}
        </h1>
        {sub && <p className="hero-sub">{sub}</p>}
      </header>
      {children}
      <footer className="landing-footer">
        <span className="landing-credits">
        {/* (Lo largo, la música y las tipografías, en «Créditos».) */}
        © {new Date().getFullYear()} · {tr(
          'Proyecto no oficial y sin ánimo de lucro, basado en el juego de mesa «Hotel» de MB (1986), marca de sus propietarios.',
          'Unofficial, non-profit project based on the MB board game “Hotel” (1986), a trademark of its owners.',
        )}
        <FooterLinks />
        </span>
        {/* Webs amigas: la de Beto, partidas por turnos (él enlaza la nuestra con su banner), y
            Oro Negro, nuestro otro juego (que enlaza a este con el banner de Hotel). */}
        <div className="friend-sites">
          <span className="friend-label">{tr('Webs amigas', 'Friend sites')}</span>
          <a className="friend-banner" href="https://hotelboardgame.servegame.com/" target="_blank" rel="noopener"
            title={tr('Otra web para jugar al Hotel, con partidas por turnos', 'Another site to play Hotel, with turn-based games')}>
            <img src="/links/beto-234x60.png" srcSet="/links/beto-234x60@2x.png 2x" width={234} height={60}
              alt={tr('Juego de mesa Hotel, partidas por turnos: hotelboardgame.servegame.com', 'Hotel board game, turn-based games: hotelboardgame.servegame.com')} />
          </a>
          <a className="friend-banner" href="https://blackgold-boardgame.net/" target="_blank" rel="noopener"
            title={tr('Oro Negro: nuestro otro juego de mesa, de petróleo, online y gratis', 'Oro Negro: our other board game, about oil, online and free')}>
            <img src="/links/oro-negro-234x60.png" srcSet="/links/oro-negro-234x60@2x.png 2x" width={234} height={60}
              alt={tr('Oro Negro, juego de mesa online: blackgold-boardgame.net', 'Oro Negro, online board game: blackgold-boardgame.net')} />
          </a>
        </div>
      </footer>
    </div>
  );
}

function LocalGame({ initial, onExit }: { initial: GameState; onExit: () => void }) {
  const [state, setState] = useState(initial);
  const [error, setErrorText] = useState<string | null>(null);
  const [errorId, setErrorId] = useState(0);
  const setError = (e: string | null) => { setErrorText(e); if (e) setErrorId((n) => n + 1); };
  // Abandonar la última persona: la partida se descarta (no queda como «partida guardada»).
  const discarded = useRef(false);
  const aliveHumans = state.players.filter((p) => !p.bot && !p.out);
  const discardAndExit = () => {
    discarded.current = true;
    try { localStorage.removeItem(SAVE_KEY); } catch { /* sin almacenamiento */ }
    onExit();
  };
  useEffect(() => {
    if (discarded.current) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { /* sin almacenamiento */ }
  }, [state]);
  // Solo en desarrollo: window.__hotel.set(estado) para probar fases concretas.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __hotel: unknown }).__hotel = { get: () => state, set: setState };
  }, [state]);
  const act = (a: Action) => {
    const actor = actorToMove(state);
    if (actor === null) return;
    const r = apply(state, actor, a, Math.random);
    if (r.ok) { setState(r.state); setError(null); } else setError(r.error);
  };
  // Turno de la IA: juega cuando se ha visto la jugada anterior (dado y coche) y una pausa.
  // (El estado anterior se guarda por identidad: el doble efecto de StrictMode no lo pisa.)
  const prev = useRef<GameState | null>(null);
  const before = useRef<GameState | null>(null);
  if (prev.current !== state) { before.current = prev.current; prev.current = state; }
  useEffect(() => {
    const actor = actorToMove(state);
    if (actor === null || !state.players[actor].bot) return;
    // (Tras la jugada de una persona no hay puntero fantasma: en local la ha hecho en esta pantalla.)
    const b = before.current;
    const anim = b ? animationMs(b, state) - (state.last && !state.players[state.last.by].bot ? ghostMs(b, state) : 0) : 0;
    const wait = anim + BOT_THINK_MS + Math.random() * BOT_THINK_JITTER_MS;
    const t = setTimeout(() => {
      const r = apply(state, actor, decide(state, actor), Math.random);
      if (r.ok) setState(r.state);
    }, wait);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <GameScreen
      state={state}
      me={null}
      act={act}
      error={error}
      errorId={errorId}
      endActions={
        <>
          <button className="big" onClick={() => setState(newGame(state.players.map((p) => p.name), { bots: state.players.flatMap((p) => (p.bot ? [p.id] : [])), levels: Object.fromEntries(state.players.map((p) => [p.id, p.ai ?? 'normal'])), colors: state.players.map((p) => PLAYER_COLORS.indexOf(p.color)) }))}>🔁 {tr('Revancha', 'Rematch')}</button>
          <button className="big secondary" onClick={onExit}>{tr('Salir al menú', 'Back to menu')}</button>
        </>
      }
      header={
        <div className="topbar">
          <button className="icon-btn" onClick={onExit} title={tr('Volver al menú (la partida queda guardada)', 'Back to menu (the game is saved)')}><Icon name="back" /><span className="long">{tr('Menú', 'Menu')}</span></button>
          <span>{tr('Partida local', 'Local game')}</span>
          {state.phase.t !== 'over' && (
            <LeaveGameButton
              // Si todas las personas ya se han arruinado (solo juegan IAs), pueden irse igual:
              // si no, había que quedarse mirando hasta el final.
              // Si no queda ninguna persona jugando (todas arruinadas, o una partida solo de IA),
              // se puede salir igual: la partida termina. (`id` -1: nadie en concreto.)
              players={aliveHumans.length ? aliveHumans : [{ id: -1, name: '', color: '' }]}
              // La última persona en abandonar termina la partida (no hay para quién seguir).
              // (Se pueden ir varios a la vez; si se van todas, la partida termina.)
              ends={(ids) => aliveHumans.every((p) => ids.includes(p.id))}
              onLeave={(ids) => aliveHumans.every((p) => ids.includes(p.id)) ? discardAndExit() : setState((G) => ({
                ...G,
                players: G.players.map((p) => (ids.includes(p.id) ? { ...p, bot: true, ai: 'normal' } : p)),
                log: [...G.log, ...ids.map((id) => bi('🏳️ {who} abandona la partida: la IA sigue en su lugar.', '🏳️ {who} leaves the game: the AI takes their place.', { who: G.players[id].name }))],
              }))}
            />
          )}
        </div>
      }
    />
  );
}

function OnlineGame({ online, onExit, invited, picked = false, quick = null }: { online: ReturnType<typeof useOnline>; onExit: () => void; invited?: string | null; picked?: boolean; quick?: string | null }) {
  const saved = savedRoom();
  const [name, setName] = useState(quick || lastOnlineName());
  /** «Jugar online ya»: solo el nombre y un botón (con «Elegir sala» se vuelve a lo de siempre). */
  const [fast, setFast] = useState(quick !== null);
  const [searching, setSearching] = useState(false);
  /** A la sala abierta con alguien conectado y más gente (la que antes se llena); si no hay
   *  ninguna, se crea una pública y sale en «Salas abiertas» de los demás. */
  const playNow = async (n: string) => {
    setSearching(true);
    let list: OpenRoom[] = [];
    try { const r = await fetch('/api/rooms', { cache: 'no-store' }); if (r.ok) list = await r.json(); } catch { /* sin lista: se crea */ }
    const best = list.filter((r) => r.live && r.players < r.max).sort((a, b) => b.players - a.players)[0];
    if (best) online.join(best.room, n); else online.create(n, MAX_PLAYERS);
  };
  // (Si ya se sabe el nombre, sin preguntar nada.)
  useEffect(() => { if (quick) void playNow(quick); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (online.error) setSearching(false); }, [online.error, online.errorId]);
  const [room, setRoom] = useState(invited ?? saved?.room ?? '');
  const [max, setMax] = useState(MAX_PLAYERS);
  const voice = useVoice(online);

  if (online.state && online.lobby) {
    return (
      <GameScreen
        state={online.state}
        me={online.you}
        act={online.act}
        connected={online.connected}
        error={online.error}
        errorId={online.errorId}
        voice={voice}
        chat={{ messages: online.chat, send: online.sendChat, reactions: online.reactions, react: online.react, muted: online.muted, mute: online.toggleMute }}
        bots={online.lobby.players.flatMap((p, i) => (p.bot || p.away ? [i] : []))}
        away={online.lobby.players.flatMap((p, i) => (p.away ? [i] : []))}
        idle={online.lobby.players.flatMap((p, i) => (p.idle ? [i] : []))}
        onBack={online.back}
        endActions={
          <>
            {online.you === online.lobby.host
              ? <button className="big" onClick={online.rematch}>🔁 {tr('Revancha', 'Rematch')}</button>
              : <p className="info">{tr('Esperando a que {who} pida la revancha…', 'Waiting for {who} to ask for a rematch…', { who: online.lobby.players[online.lobby.host]?.name })}</p>}
            <button className="big secondary" onClick={onExit}>{tr('Salir', 'Leave')}</button>
          </>
        }
        header={
          <div className="topbar">
            <button className="icon-btn" onClick={() => {
              // En plena partida, salir es dejar el asiento (la IA lo lleva al rato): se pregunta antes.
              if (online.state?.phase.t !== 'over' && !confirm(tr('¿Salir de la partida? La IA jugará por ti hasta que vuelvas desde el menú.', 'Leave the game? The AI will play for you until you come back from the menu.'))) return;
              onExit();
            }} title={tr('Salir de la sala', 'Leave the room')}><Icon name="back" /><span className="long">{tr('Salir', 'Exit')}</span></button>
            <span>{tr('Sala', 'Room')} <b>{online.lobby.room}</b></span>
            {!online.connected && <span className="warn">{tr('reconectando…', 'reconnecting…')}</span>}
            <InviteButton room={online.lobby.room} />
            {online.state.phase.t !== 'over' && online.connected && online.you >= 0 && !online.state.players[online.you]?.bot && !online.state.players[online.you]?.out && (
              <LeaveGameButton
                self
                players={[online.state.players[online.you]]}
                onLeave={() => { if (online.resign()) onExit(); }}
              />
            )}
            <VoiceButton voice={voice} />
          </div>
        }
      />
    );
  }

  if (online.lobby) {
    const isHost = online.you === online.lobby.host;
    return (
      <LandingShell
        compact
        kicker={tr('Sala', 'Room')}
        title={online.lobby.room}
        sub={tr('Pasa este código a tus amigos para que se unan, o enséñales el QR.', 'Give this code to your friends so they can join, or show them the QR.')}
      >
        {/* Jugadores a la izquierda y el chat a la derecha (en el móvil, debajo): antes el chat iba
            al pie de la tarjeta y, en una pantalla baja, se quedaba en una sola línea. */}
        <div className="lobby-layout">
        <section className="panel landing-card lobby-card">
          <div className="lobby-head">
            <h2><span className="card-icon"><Icon name="users" size={20} /></span>{tr('Jugadores', 'Players')} <small>{online.lobby.players.length}/{online.lobby.max}</small></h2>
            <InviteButton room={online.lobby.room} />
          </div>
          {online.lobby.players.map((p, i) => (
            <div className="row" key={i}>
              {/* Tu color (y, si eres el anfitrión, el de las IA): solo los libres. */}
              <ColorPicker value={p.color ?? i}
                onPick={i === online.you ? (c) => online.setColor(c) : p.bot && isHost ? (c) => online.setColor(c, i) : undefined}
                holder={(c) => { const j = online.lobby!.players.findIndex((q, k) => (q.color ?? k) === c); return j >= 0 ? (online.lobby!.players[j].bot ? botName(online.lobby!.players[j].name) : online.lobby!.players[j].name) : null; }} />
              <b>{p.bot ? botName(p.name) : p.name}</b>
              {p.bot && <small className="bot-tag" title={tr('Jugador IA', 'AI player')}>🤖 {tr('IA', 'AI')}</small>}
              {p.bot && <AiLevelButton level={p.ai ?? 'normal'} onChange={isHost ? (l) => online.botLevel(i, l) : undefined} />}
              {i === online.you && <small className="you">{tr('tú', 'you')}</small>}
              {!p.connected && <small>({tr('desconectado', 'disconnected')})</small>}
              {p.bot && isHost && <button className="icon-btn bot-remove" onClick={() => online.removeBot(i)} title={tr('Quitar esta IA', 'Remove this AI')} aria-label={tr('Quitar esta IA', 'Remove this AI')}><Icon name="close" size={16} /></button>}
              {!p.bot && isHost && i !== online.you && (
                <button className="icon-btn bot-remove" title={tr('Echar de la sala', 'Remove from the room')} aria-label={tr('Echar a {who} de la sala', 'Remove {who} from the room', { who: p.name })}
                  onClick={() => { if (confirm(tr('¿Echar a {who} de la sala? No podrá volver a entrar.', "Remove {who} from the room? They won't be able to come back.", { who: p.name }))) online.kick(i); }}>
                  <Icon name="close" size={16} />
                </button>
              )}
              {!p.bot && <VoiceWave voice={voice} player={i} color={PLAYER_COLORS[p.color ?? i]} />}
              {!p.bot && <MicBadge voice={voice} player={i} me={online.you} color={PLAYER_COLORS[p.color ?? i]} />}
            </div>
          ))}
          {isHost && online.lobby.players.length < online.lobby.max && (
            <button className="big secondary" onClick={() => online.addBot(getLang())}>🤖 {tr('Añadir IA', 'Add AI')}</button>
          )}
          {isHost ? (
            <>
              {/* Online es para jugar con otras personas (la IA, de relleno): hacen falta al menos 2. */}
              <button className="big" disabled={online.lobby.players.filter((p) => !p.bot).length < 2} onClick={online.start}>
                {tr('Empezar partida', 'Start game')}
              </button>
              {online.lobby.players.filter((p) => !p.bot).length < 2 && (
                <p className="lobby-hint">{tr('Invita al menos a una persona para empezar. Para jugar solo contra la IA, usa la partida local.', 'Invite at least one person to start. To play alone against the AI, use a local game.')}</p>
              )}
            </>
          ) : (
            <p>{tr('Esperando a que el anfitrión empiece…', 'Waiting for the host to start…')}</p>
          )}
          {isHost && (
            // Opciones del anfitrión en una sola fila (así la sala cabe sin scroll).
            <div className="lobby-options">
              <MaxPlayersPicker value={online.lobby.max} min={online.lobby.players.length} onChange={online.setMax} />
              <label className="row lobby-public" title={tr('Cualquiera puede verla en la portada y unirse', 'Anyone can see it on the home screen and join')}>
                <input type="checkbox" checked={!online.lobby.private} onChange={(e) => online.setPrivate(!e.target.checked)} />
                {tr('Sala pública (sale en «Salas abiertas»)', 'Public room (listed in “Open rooms”)')}
              </label>
            </div>
          )}
          {online.error && <div className="error">{L(online.error)}</div>}
        </section>
        <section className="panel landing-card lobby-chat-card">
          <div className="lobby-head"><h2><span className="card-icon"><Icon name="chat" size={20} /></span>{tr('Chat', 'Chat')}</h2></div>
          <div className="row voice-row">{tr('Chat de voz', 'Voice chat')}: <VoiceButton voice={voice} /></div>
          <div className="lobby-chat">
            <ChatPanel
              chat={{ messages: online.chat, send: online.sendChat, muted: online.muted, mute: online.toggleMute }}
              players={online.lobby.players.map((p, i) => ({ name: p.bot ? botName(p.name) : p.name, color: PLAYER_COLORS[p.color ?? i] }))}
              me={online.you}
            />
          </div>
        </section>
        </div>
        <div className="landing-more"><button onClick={onExit}><Icon name="back" size={17} /> {tr('Salir de la sala', 'Leave the room')}</button></div>
      </LandingShell>
    );
  }

  if (fast) {
    const bad = !name.trim() || clashesWithBot(name);
    return (
      <LandingShell compact kicker={tr('Partida online', 'Online game')} sub={tr('Te llevamos a una sala con gente o abrimos una nueva para que se unan.', "We'll take you to a room with people, or open a new one for others to join.")}>
        {searching && !online.error ? <p className="landing-note quick-searching">⏳ {tr('Buscando partida…', 'Finding a game…')}</p> : (
          <>
            <label className="landing-name">
              <span>{tr('Tu nombre', 'Your name')}</span>
              <input value={name} maxLength={NAME_MAX} autoFocus placeholder={tr('¿Cómo te llamas?', "What's your name?")} onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !bad) void playNow(name.trim()); }}
                className={clashesWithBot(name) ? 'bad' : undefined} aria-invalid={clashesWithBot(name)} />
            </label>
            {clashesWithBot(name) && <p className="name-warn landing-note">⚠ {tr('Ese nombre es de una IA: elige otro', "That's an AI's name: choose another")}</p>}
            <button className="big quick-play" disabled={bad} onClick={() => void playNow(name.trim())}>⚡ {tr('Jugar online ya', 'Play online now')}</button>
            {online.error && <div className="error landing-error">{L(online.error)}</div>}
          </>
        )}
        <div className="landing-more">
          <button onClick={onExit}><Icon name="back" size={17} /> {tr('Menú', 'Menu')}</button>
          <button onClick={() => { setSearching(false); setFast(false); }}>🔑 {tr('Elegir sala o crear una', 'Pick or create a room')}</button>
        </div>
      </LandingShell>
    );
  }

  return (
    <LandingShell compact kicker={tr('Partida online', 'Online game')} sub={tr('Juega con tus amigos, cada uno desde su navegador, con chat de texto y de voz.', 'Play with your friends, each from their own browser, with text and voice chat.')}>
      {invited && <p className="landing-note">🎟️ {picked ? tr('Sala', 'Room') : tr('Te han invitado a la sala', "You've been invited to room")} <b>{invited}</b>: {tr('escribe tu nombre y pulsa «Unirse».', 'type your name and press “Join”.')}</p>}
      <label className="landing-name">
        <span>{tr('Tu nombre', 'Your name')}</span>
        <input value={name} maxLength={NAME_MAX} placeholder={tr('¿Cómo te llamas?', "What's your name?")} onChange={(e) => setName(e.target.value)}
          className={clashesWithBot(name) ? 'bad' : undefined} aria-invalid={clashesWithBot(name)} />
      </label>
      {clashesWithBot(name) && <p className="name-warn landing-note">⚠ {tr('Ese nombre es de una IA: elige otro', "That's an AI's name: choose another")}</p>}
      <div className="menu-cards">
        <section className="panel landing-card">
          <h2><span className="card-icon"><Icon name="sparkle" size={20} /></span>{tr('Crear sala', 'Create a room')}</h2>
          <p>{tr('Serás el anfitrión: invita a tus amigos con el código o el QR y añade IA si faltan jugadores.', "You'll be the host: invite your friends with the code or the QR and add AI players if you're short.")}</p>
          <MaxPlayersPicker value={max} onChange={setMax} />
          <button className="big" disabled={!name.trim() || clashesWithBot(name)} onClick={() => online.create(name, max)}>{tr('Crear sala', 'Create room')}</button>
        </section>
        <section className="panel landing-card">
          <h2><span className="card-icon"><Icon name="key" size={20} /></span>{tr('Unirse a una sala', 'Join a room')}</h2>
          <p>{tr('Escribe el código de 4 letras que te han pasado.', 'Type the 4-letter code you were given.')}</p>
          <input className="room-code-input" value={room} maxLength={4} placeholder="ABCD" aria-label={tr('Código de sala', 'Room code')} onChange={(e) => setRoom(e.target.value.toUpperCase())} />
          <OpenRooms onPick={setRoom} selected={room} />
          <button className="big" disabled={!name.trim() || clashesWithBot(name) || room.length !== 4} onClick={() => online.join(room, name)}>{tr('Unirse', 'Join')}</button>
        </section>
      </div>
      {online.error && <div className="error landing-error">{L(online.error)}</div>}
      <div className="landing-more"><button onClick={onExit}><Icon name="back" size={17} /> {tr('Menú', 'Menu')}</button></div>
    </LandingShell>
  );
}

/** Máximo de jugadores de una sala online (personas e IA): de MIN_PLAYERS a MAX_PLAYERS. */
function MaxPlayersPicker({ value, min = MIN_PLAYERS, onChange }: { value: number; min?: number; onChange: (n: number) => void }) {
  const opts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
  return (
    <div className="row max-players" role="group" aria-label={tr('Máximo de jugadores', 'Max players')}>
      <span>{tr('Máximo de jugadores', 'Max players')}</span>
      {opts.map((n) => (
        <button key={n} className={n === value ? 'selected' : ''} aria-pressed={n === value} disabled={n < min}
          title={n < min ? tr('Ya hay más jugadores en la sala', 'There are already more players in the room') : undefined}
          onClick={() => onChange(n)}>{n}</button>
      ))}
    </div>
  );
}
