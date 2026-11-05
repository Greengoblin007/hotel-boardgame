import { describe, expect, it } from 'vitest';
import { bi, pickLang } from './i18n';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { it as itL } from './locales/it';
import { pt } from './locales/pt';

const holes = (t: string) => [...new Set([...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',');

describe('traducciones', () => {
  for (const [name, table] of Object.entries({ fr, de, it: itL, pt })) {
    it(`${name}: cada traducción lleva los mismos datos que el original`, () => {
      const bad = Object.entries(table).filter(([es, t]) => holes(es) !== holes(t));
      expect(bad).toEqual([]);
    });
  }
  it('plantillas del motor, con dinero, listas y mensajes dentro de otros', () => {
    const what = bi('{n} edificios en el {hotel}', '{n} buildings at the {hotel}', { n: 3, hotel: 'Royal' });
    const msg = bi('{who} pide permiso para {what}: concedido ({price}).', '{who} asks for a permit for {what}: granted ({price}).', { who: 'Ana', what, price: { m: 1800 } });
    expect(pickLang(msg, 'es')).toBe('Ana pide permiso para 3 edificios en el Royal: concedido ($1.800).');
    expect(pickLang(msg, 'en')).toBe('Ana asks for a permit for 3 buildings at the Royal: granted ($1,800).');
    expect(pickLang(bi('Empate a {n} entre {who}', 'Tie at {n} between {who}', { n: 5, who: { l: ['A', 'B', 'C'] } }), 'es')).toBe('Empate a 5 entre A, B y C');
    // Lo antiguo (sin datos aparte) se sigue viendo.
    expect(pickLang(bi('Hola', 'Hi'), 'en')).toBe('Hi');
    expect(pickLang('Solo en español', 'en')).toBe('Solo en español');
  });
});
