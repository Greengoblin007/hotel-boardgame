import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { tr } from './i18n';
import { overlayRoot } from './overlays';
import { RulesModal } from './RulesHelp';

// «¿Primera vez?» en la portada: de qué va el juego en dos frases, con las reglas a un toque.
// Solo hasta que se cierra o se empieza una partida (se recuerda en este navegador).

const KEY = 'hotel.introSeen';
const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
export const markIntroSeen = () => { try { localStorage.setItem(KEY, '1'); } catch { /* sin almacenamiento */ } };

export function FirstTime() {
  const [show, setShow] = useState(() => !seen());
  const [rules, setRules] = useState(false);
  if (!show) return null;
  return (
    <p className="first-time">
      <b>{tr('¿Primera vez?', 'First time?')}</b>{' '}
      {tr('Compra solares, construye hoteles y cobra a quien se aloje en ellos: gana quien arruine a los demás.', 'Buy land, build hotels and charge whoever stays in them: whoever bankrupts the others wins.')}{' '}
      <button className="first-time-rules" onClick={() => setRules(true)}>{tr('Ver las reglas', 'See the rules')}</button>
      <button className="icon-btn first-time-close" onClick={() => { markIntroSeen(); setShow(false); }} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" size={14} /></button>
      {rules && createPortal(<RulesModal onClose={() => setRules(false)} />, overlayRoot())}
    </p>
  );
}
