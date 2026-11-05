import { Component, type ReactNode } from 'react';
import { tr } from './i18n';

/**
 * Último recurso si algo falla al pintar: en vez de una página en blanco, un aviso con
 * la opción de borrar lo guardado en este navegador (partida local, sala, consejos…).
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    if (!this.state.failed) return this.props.children;
    const reset = () => {
      try { Object.keys(localStorage).filter((k) => k.startsWith('hotel.') && k !== 'hotel.history').forEach((k) => localStorage.removeItem(k)); } catch { /* sin almacenamiento */ }
      location.reload();
    };
    return (
      <div className="crash">
        <div className="panel">
          <h2>{tr('Algo ha fallado', 'Something went wrong')}</h2>
          <p>{tr('Prueba a recargar la página. Si vuelve a pasar, borra los datos guardados del juego en este navegador (el historial se conserva).', 'Try reloading the page. If it happens again, clear the game data saved in this browser (the history is kept).')}</p>
          <div className="row">
            <button className="big secondary" onClick={() => location.reload()}>{tr('Recargar', 'Reload')}</button>
            <button className="big" onClick={reset}>{tr('Borrar datos y recargar', 'Clear data and reload')}</button>
          </div>
        </div>
      </div>
    );
  }
}
