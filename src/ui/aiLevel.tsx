import { AI_LEVELS, levelOf, type AiLevel } from '../game/ai';
import { tr } from './i18n';

const AI_LABEL = (l: AiLevel) => ({
  easy: tr('🙂 Fácil', '🙂 Easy'), normal: tr('⚖️ Normal', '⚖️ Normal'), hard: tr('🔥 Difícil', '🔥 Hard'),
})[l];
const AI_HINT = (l: AiLevel) => ({
  easy: tr('Juega por impulso: va a por los hoteles vistosos, construye de uno en uno y se despista', 'Plays on impulse: goes for flashy hotels, builds one at a time and gets distracted'),
  normal: tr('Sabe qué hoteles interesan y construye con cabeza', 'Knows which hotels are worth it and builds sensibly'),
  hard: tr('Juega como un veterano: prioriza el Boomerang, bloquea tus entradas, compra a mitad de precio tus solares vacíos y guarda para las estancias', 'Plays like a veteran: goes for the Boomerang, blocks your entrances, half-price buys your empty plots and saves for stays'),
})[l];

/** Botón que va cambiando la dificultad de una IA (fácil → normal → difícil). */
export function AiLevelButton({ level: raw, onChange }: { level: AiLevel | string; onChange?: (l: AiLevel) => void }) {
  const level = levelOf(raw);
  const next = AI_LEVELS[(AI_LEVELS.indexOf(level) + 1) % AI_LEVELS.length];
  return (
    <button type="button" className={`ai-level ${level}`} disabled={!onChange} title={`${AI_HINT(level)}. ${tr('Pulsa para cambiar.', 'Click to change.')}`} onClick={() => onChange?.(next)}>
      {AI_LABEL(level)}
    </button>
  );
}
