import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { tr } from './i18n';
import { overlayRoot } from './overlays';
import { RulesModal } from './RulesHelp';
import { TRACKS } from './musicTracks';

/** El correo de contacto, armado al usarlo: así no está escrito tal cual en la página (los
 *  robots que buscan direcciones para mandar spam no lo encuentran). */
// (Guardado al revés: el compilador no puede juntarlo de antemano, como hacía con «'info' + '@'».)
const contact = () => [...'ten.emagdraob-letoh@ofni'].reverse().join('');

/** El código, para quien quiera colaborar (dibujos de los hoteles, traducciones, arreglos…). */
const GITHUB = 'https://github.com/Greengoblin007/hotel-boardgame';

/** El logo de GitHub (relleno, no de línea como los de Icon), del alto de la letra. */
const GitHubMark = () => (
  <svg className="gh-mark" viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden focusable="false">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

type Win ='rules' | 'credits' | 'privacy' | null;

/** Pasar la web a alguien: la hoja de compartir del sistema (móvil, Mac…) o, si no hay,
 *  el enlace copiado. Devuelve si se copió (para decirlo). */
async function share(): Promise<boolean> {
  const url = `${location.origin}/`;
  const text = tr('¿Echamos un Hotel? El juego de mesa de construir hoteles, gratis en el navegador.', 'Fancy a game of Hotel? The hotel-building board game, free in your browser.');
  if (navigator.share) {
    try { await navigator.share({ title: 'Hotel', text, url }); return false; }
    catch (e) { if ((e as Error).name === 'AbortError') return false; } // (cancelado: nada más)
  }
  try { await navigator.clipboard.writeText(url); return true; } catch { prompt(tr('Copia el enlace:', 'Copy the link:'), url); return false; }
}

/** Enlaces del pie de la portada: reglas, créditos, compartir, contacto y la nota de privacidad. */
export function FooterLinks() {
  const [open, setOpen] = useState<Win>(null);
  const [copied, setCopied] = useState(false);
  const close = () => setOpen(null);
  return (
    <span className="footer-links">
      <button className="footer-link" onClick={() => setOpen('rules')}>{tr('Reglas', 'Rules')}</button>
      {' · '}
      <button className="footer-link" onClick={() => setOpen('credits')}>{tr('Créditos', 'Credits')}</button>
      {' · '}
      <button className="footer-link" onClick={async () => { if (await share()) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>
        {copied ? tr('¡Enlace copiado!', 'Link copied!') : tr('Compartir', 'Share')}
      </button>
      {' · '}
      <a className="footer-link" href={GITHUB} target="_blank" rel="noopener noreferrer"
        aria-label="GitHub" title={tr('El código en GitHub: ¡colabora!', 'The code on GitHub: contribute!')}><GitHubMark /><span className="gh-label"> GitHub</span></a>
      {' · '}
      <a className="footer-link" href="#contacto" onClick={(e) => { e.preventDefault(); location.href = `mailto:${contact()}`; }}
        title={tr('Escríbenos', 'Write to us')}>{tr('Contacto', 'Contact')}</a>
      {' · '}
      <button className="footer-link" onClick={() => setOpen('privacy')}>{tr('Privacidad', 'Privacy')}</button>
      {open && createPortal(
        open === 'rules' ? <RulesModal onClose={close} /> : open === 'credits' ? <CreditsModal onClose={close} /> : <PrivacyModal onClose={close} />,
        overlayRoot(),
      )}
    </span>
  );
}

/** De dónde sale cada cosa y quién la hizo: el juego original, el arte, la música, las
 *  tipografías y el efecto CRT. */
function CreditsModal({ onClose }: { onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box credits" ref={ref} role="dialog" aria-modal="true" aria-labelledby="credits-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="credits-title">✨ {tr('Créditos', 'Credits')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <dl>
          <dt>{tr('El juego', 'The game')}</dt>
          <dd>{tr('Proyecto no oficial, sin ánimo de lucro, basado en el juego de mesa «Hotel» de MB (1986). «Hotel» es una marca de sus respectivos propietarios.', 'Unofficial, non-profit project based on the MB board game “Hotel” (1986). “Hotel” is a trademark of its respective owners.')}</dd>
          <dt>{tr('Ilustraciones', 'Artwork')}</dt>
          <dd>{tr('Propias, y recreaciones de elementos del juego original.', 'Original, plus recreations of elements from the original game.')}</dd>
          <dt>{tr('Música', 'Music')}</dt>
          <dd>
            <ul>{TRACKS.map((t) => <li key={t.file}>«{t.title}» — {t.author}</li>)}</ul>
            {tr('De Pixabay, con su licencia de contenido.', 'From Pixabay, under its content license.')}
          </dd>
          <dt>{tr('Tipografías', 'Fonts')}</dt>
          <dd>{tr('Bungee y Bungee Shade (David Jonathan Ross), Nunito (Vernon Adams) y Playfair Display (Claus Eggers Sørensen), con licencia SIL Open Font.', 'Bungee and Bungee Shade (David Jonathan Ross), Nunito (Vernon Adams) and Playfair Display (Claus Eggers Sørensen), under the SIL Open Font License.')}</dd>
          <dt>{tr('Efecto CRT', 'CRT effect')}</dt>
          <dd>{tr('Basado en crtemu, de crtview, de Mattias Gustavsson (MIT / dominio público).', 'Based on crtemu, from crtview, by Mattias Gustavsson (MIT / public domain).')}</dd>
        </dl>
      </div>
    </div>
  );
}

/** Qué se guarda y qué no: sin cookies, sin publicidad, sin registro. */
function PrivacyModal({ onClose }: { onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box privacy" ref={ref} role="dialog" aria-modal="true" aria-labelledby="privacy-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="privacy-title">🔒 {tr('Privacidad', 'Privacy')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <ul>
          <li>{tr('Esta web no usa cookies, ni publicidad, ni registro.', 'This site uses no cookies, no ads and no sign-up.')}</li>
          <li>{tr('Tu navegador guarda en tu equipo la partida, tus ajustes y tu asiento en las partidas online. Nada de eso se envía a ningún sitio.', 'Your browser keeps your game, your settings and your seat in online games on your device. None of it is sent anywhere.')}</li>
          <li>{tr('Contamos las visitas de forma anónima: solo cifras, sin direcciones IP, nombres ni rastreo.', 'We count visits anonymously: just numbers, with no IP addresses, names or tracking.')}</li>
          <li>{tr('El chat de voz va directo entre los jugadores (o, si hace falta, a través de un servidor de Cloudflare) y no se graba. El chat escrito se borra al terminar la partida.', 'Voice chat goes straight between players (or, when needed, through a Cloudflare server) and is never recorded. Text chat is deleted when the game ends.')}</li>
          <li>{tr('La web llega a través de Cloudflare, que procesa las conexiones para entregarla. Todo lo demás, fuentes incluidas, se sirve desde aquí mismo.', 'The site is delivered through Cloudflare, which handles the connections to serve it. Everything else, fonts included, is served from here.')}</li>
        </ul>
        <p>{tr('¿Dudas? Escríbenos a {who}.', 'Questions? Write to {who}.', { who: contact() })}</p>
      </div>
    </div>
  );
}
