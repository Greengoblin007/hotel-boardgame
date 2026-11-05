import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from './i18n';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { overlayRoot } from './overlays';

const LOCAL = ['localhost', '127.0.0.1', '[::1]', '::1'];

/** Enlace para unirse a la sala. En localhost usa la IP de la red local (si no, el móvil no llega). */
function useInviteUrl(room: string): { url: string; lanOnly: boolean } {
  const [host, setHost] = useState<string | null>(null);
  const isLocal = LOCAL.includes(location.hostname);
  useEffect(() => {
    if (!isLocal) return;
    // En la red de casa se entra por el servidor del juego (que sirve la web compilada), no
    // por el de desarrollo, que solo escucha en este ordenador.
    fetch('/api/lan').then((r) => r.json())
      .then((d: { ips: string[]; port?: number }) => setHost(d.ips[0] ? `${d.ips[0]}:${d.port ?? 3000}` : null))
      .catch(() => setHost(null));
  }, [isLocal]);
  const origin = isLocal && host ? `http://${host}` : location.origin;
  return { url: `${origin}/?sala=${room}`, lanOnly: isLocal };
}

/** Código QR dibujado en SVG (cuadritos negros sobre blanco). */
function QR({ text }: { text: string }) {
  const { n, cells } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    const cells: [number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) cells.push([c, r]);
    return { n, cells };
  }, [text]);
  return (
    <svg className="qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges" role="img" aria-label={tr('Código QR de la invitación', 'Invitation QR code')}>
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      {cells.map(([x, y]) => <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill="#111" />)}
    </svg>
  );
}

/** Botón «Invitar»: abre el QR y el enlace de la sala para copiarlo o compartirlo. */
export function InviteButton({ room, big = false }: { room: string; big?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={big ? 'big secondary' : 'icon-btn invite-btn'} onClick={() => setOpen(true)} title={tr('Invitar a la sala', 'Invite to the room')} aria-label={tr('Invitar', 'Invite')}><Icon name="invite" /><span className="long">{tr('Invitar', 'Invite')}</span></button>
      {/* En <body>, no dentro de la barra de arriba (heredaría su estilo). */}
      {open && createPortal(<InviteModal room={room} onClose={() => setOpen(false)} />, overlayRoot())}
    </>
  );
}

function InviteModal({ room, onClose }: { room: string; onClose: () => void }) {
  const { url, lanOnly } = useInviteUrl(room);
  const [copied, setCopied] = useState(false);
  const ref = useDialog<HTMLDivElement>(onClose);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* sin portapapeles */ }
  };
  const share = typeof navigator.share === 'function'
    ? () => navigator.share({ title: 'Hotel', text: tr('¡Únete a mi partida de Hotel! Sala {room}', 'Join my game of Hotel! Room {room}', { room }), url }).catch(() => {})
    : null;
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box invite" ref={ref} role="dialog" aria-modal="true" aria-labelledby="invite-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="invite-title">{tr('Invitar a la sala', 'Invite to room')} <span className="room-code">{room}</span></h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <p>{tr('Escanea el código con el móvil o comparte el enlace:', 'Scan the code with your phone or share the link:')}</p>
        <QR text={url} />
        <div className="invite-link">
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <button onClick={copy}>{copied ? `✓ ${tr('Copiado', 'Copied')}` : tr('Copiar', 'Copy')}</button>
          {share && <button onClick={share}>{tr('Compartir', 'Share')}</button>}
        </div>
        {lanOnly && <small className="muted">{tr('Este enlace funciona con dispositivos de tu misma red wifi. Para jugar desde fuera, hay que publicar el juego en internet.', 'This link works for devices on your same wifi network. To play from elsewhere, the game has to be published on the internet.')}</small>}
      </div>
    </div>
  );
}
