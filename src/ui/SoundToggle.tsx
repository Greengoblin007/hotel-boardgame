import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LANG_NAMES, LANGS } from '../game/i18n';
import { isMusicOn, musicStyle, onMusicChange, onMusicStyleChange, setMusicOn, setMusicStyle } from './music';
import { isMuted, onMuteChange, setMuted } from './sound';
import { setLang, tr, useLang } from './i18n';
import { Icon } from './Icon';
import { ModePicker } from './ModePicker';
import { setCardPeek, useCardPeek } from './CardPeek';
import { setScreen, useScreen } from './retro';
import { crtAvailable } from './crt';
import { overlayRoot } from './overlays';

/** Ajustes (engranaje: idioma, modo de juego, música, tarjetas y pantalla), música de fondo y efectos de sonido. */
export function SoundToggle() {
  const [muted, setM] = useState(isMuted());
  const [music, setMu] = useState(isMusicOn());
  useEffect(() => onMuteChange(setM), []);
  useEffect(() => onMusicChange(setMu), []);
  return (
    <span className="sound-toggles">
      <SettingsPicker />
      <button className={`icon-btn${music ? '' : ' off'}`} onClick={() => setMusicOn(!music)} aria-pressed={music}
        title={music ? tr('Quitar la música', 'Music off') : tr('Poner música', 'Music on')} aria-label={tr('Música', 'Music')}>
        <Icon name={music ? 'music' : 'musicOff'} />
      </button>
      <button className={`icon-btn${muted ? ' off' : ''}`} onClick={() => setMuted(!muted)} aria-pressed={!muted}
        title={muted ? tr('Activar efectos', 'Sound effects on') : tr('Silenciar efectos', 'Mute sound effects')} aria-label={tr('Efectos de sonido', 'Sound effects')}>
        <Icon name={muted ? 'volumeOff' : 'volume'} />
      </button>
    </span>
  );
}

/** Los ajustes (idioma, modo de juego y velocidad), en un menú bajo el engranaje. */
function SettingsPicker() {
  const [open, setOpen] = useState(false);
  const lang = useLang();
  const peek = useCardPeek();
  const screen = useScreen();
  const [style, setStyle] = useState(musicStyle());
  useEffect(() => onMusicStyleChange(() => setStyle(musicStyle())), []);
  const menu = useRef<HTMLSpanElement>(null);
  const ref = useDismiss(open, () => setOpen(false), menu);
  // (Fuera de la barra, encima de todo y siempre dentro de la pantalla: en el móvil el
  // engranaje queda en medio de la barra y el menú se salía por la izquierda.)
  useLayoutEffect(() => {
    const b = ref.current?.getBoundingClientRect(), m = menu.current;
    if (!open || !b || !m) return;
    const w = m.offsetWidth;
    m.style.top = `${b.bottom + 6}px`;
    m.style.left = `${Math.max(12, Math.min(b.right - w, innerWidth - 12 - w))}px`;
  });
  return (
    <span className="lang-picker" ref={ref}>
      <button className={`icon-btn${open ? ' on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}
        title={`${tr('Ajustes', 'Settings')} · ${tr('Idioma', 'Language')}`} aria-label={tr('Ajustes', 'Settings')}>
        <Icon name="gear" />
      </button>
      {open && createPortal(
        <span className="settings-menu" ref={menu} role="dialog" aria-label={tr('Ajustes', 'Settings')}>
          {/* Idioma: cada uno con su nombre en su idioma (así lo encuentra quien no entiende el actual). */}
          <span className="mode-row lang-row" role="radiogroup" aria-label="Idioma · Language">
            <span className="mode-label">{tr('Idioma', 'Language')}</span>
            {LANGS.map((l) => (
              <button key={l} role="radio" aria-checked={l === lang} lang={l} className={l === lang ? 'on' : ''} onClick={() => setLang(l)}>{LANG_NAMES[l]}</button>
            ))}
          </span>
          <ModePicker />
          {/* Música de fondo: temas vaporwave grabados o la generada en directo (la de siempre). */}
          <span className="mode-row" role="radiogroup" aria-label={tr('Música de fondo', 'Background music')}>
            <span className="mode-label">{tr('Música', 'Music')}</span>
            <button role="radio" aria-checked={style === 'vaporwave'} className={style === 'vaporwave' ? 'on' : ''} onClick={() => setMusicStyle('vaporwave')}>🌴 Vaporwave</button>
            <button role="radio" aria-checked={style === 'generated'} className={style === 'generated' ? 'on' : ''} onClick={() => setMusicStyle('generated')}>🎹 {tr('Original', 'Original')}</button>
          </span>
          {/* Tarjetas de los hoteles: en pequeño cuando ayudan a decidir, o solo al pulsar un hotel. */}
          <span className="mode-row" role="radiogroup" aria-label={tr('Tarjetas de los hoteles', 'Hotel cards')}>
            <span className="mode-label">{tr('Tarjetas', 'Cards')}</span>
            <button role="radio" aria-checked={peek} className={peek ? 'on' : ''} onClick={() => setCardPeek(true)}>{tr('Automáticas', 'Automatic')}</button>
            <button role="radio" aria-checked={!peek} className={peek ? '' : 'on'} onClick={() => setCardPeek(false)}>{tr('Al pulsar', 'On tap')}</button>
          </span>
          {/* Pantalla: normal, con líneas de televisor antiguo (scanlines) o de televisor entero (CRT). */}
          <span className="mode-row" role="radiogroup" aria-label={tr('Pantalla', 'Screen')}>
            <span className="mode-label">{tr('Pantalla', 'Screen')}</span>
            <button role="radio" aria-checked={screen === 'normal'} className={screen === 'normal' ? 'on' : ''} onClick={() => setScreen('normal')}>{tr('Normal', 'Normal')}</button>
            <button role="radio" aria-checked={screen === 'retro'} className={screen === 'retro' ? 'on' : ''} onClick={() => setScreen('retro')}
              title={tr('Líneas de pantalla antigua (scanlines)', 'Old-screen scanlines')}>📺 {tr('Retro', 'Retro')}</button>
            {/* (Solo donde funciona: Chrome/Edge de ordenador. En los demás no sale.) */}
            {crtAvailable() && (
              <button role="radio" aria-checked={screen === 'crt'} className={screen === 'crt' ? 'on' : ''} onClick={() => setScreen('crt')}
                title={tr('Toda la pantalla como en un televisor antiguo (experimental, solo Chrome)', 'The whole screen as on an old TV (experimental, Chrome only)')}>🖥️ CRT</button>
            )}
          </span>
        </span>,
        overlayRoot(),
      )}
    </span>
  );
}

/** Un menú desplegable que se cierra al tocar fuera o con Esc. */
function useDismiss(open: boolean, close: () => void, also?: React.RefObject<HTMLElement>) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !also?.current?.contains(t)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // (Al cambiar el tamaño de la ventana se cierra: si no, se quedaría donde estaba el botón.)
    const resize = () => close();
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); window.removeEventListener('resize', resize); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}
