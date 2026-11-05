import { useEffect, useState } from 'react';
import { tr } from './i18n';
import { isMusicOn, onMusicChange } from './music';
import { isAudioUnlocked, onAudioUnlockedChange } from './sound';

/**
 * Aviso de la portada: el navegador no deja sonar la música hasta que se toca la página.
 * Desaparece en cuanto suena: vale cualquier toque, así que es un aviso, no un botón.
 */
export function MusicHint() {
  const [unlocked, setUnlocked] = useState(isAudioUnlocked());
  const [music, setMusic] = useState(isMusicOn());
  useEffect(() => onAudioUnlockedChange(() => setUnlocked(true)), []);
  useEffect(() => onMusicChange(setMusic), []);
  if (unlocked || !music) return null;
  return (
    <span className="music-hint" role="status" title={tr('El navegador necesita que toques la página para dejar sonar la música', 'The browser needs you to tap the page before it lets the music play')}>
      🎵 {tr('Toca la pantalla para oír música', 'Tap the screen to hear the music')}
    </span>
  );
}
