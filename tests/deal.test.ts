import { describe, expect, it } from 'vitest';
import { DEAL_STEPS, PHASES, clampStep, stepByKey, stepProgress, stepState } from '../lib/crm/deal';

describe('7 krokov obchodu', () => {
  it('7 krokov v poradí, v troch fázach podľa návrhu', () => {
    expect(DEAL_STEPS.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(DEAL_STEPS.map((s) => s.phase)).toEqual(['predaj', 'zmluvy', 'zmluvy', 'zmluvy', 'zmluvy', 'odovzdanie', 'odovzdanie']);
    expect(PHASES.map((p) => p.label)).toEqual(['Predaj', 'Zmluvy a financovanie', 'Odovzdanie a uzavretie']);
  });
  it('kľúče dokladov sú jedinečné a prejdú kontrolou v databáze (0014)', () => {
    const keys = DEAL_STEPS.flatMap((s) => s.checks.map((c) => c.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z0-9_]{1,40}$/);
    for (const s of DEAL_STEPS) expect(s.checks.length).toBeGreaterThan(0);
  });
  it('stav kroku', () => {
    expect([1, 3, 5].map((n) => stepState(n, 3))).toEqual(['vyplnene', 'na_rade', 'caka']);
  });
  it('krok z URL sa obmedzí na 1 až 7', () => {
    expect([clampStep('0'), clampStep('4'), clampStep('99'), clampStep('x')]).toEqual([1, 4, 7, 1]);
  });
  it('položka patrí práve jednému kroku a postup sa počíta', () => {
    expect(stepByKey('rz_podpisana')?.n).toBe(2);
    expect(stepByKey('neexistuje')).toBeUndefined();
    expect(stepProgress(DEAL_STEPS[0]!, new Set(['lv_overeny', 'rz_podpisana']))).toEqual({ done: 1, total: 5 });
  });
});

describe('uzavretie obchodu', () => {
  it('zoznam všetkých dokladov a chýbajúce po krokoch', async () => {
    const { ALL_CHECK_KEYS, DEAL_STEPS, missingChecks, stepStateClosed } = await import('../lib/crm/deal');
    expect(ALL_CHECK_KEYS.length).toBe(DEAL_STEPS.reduce((a, s) => a + s.checks.length, 0));
    expect(new Set(ALL_CHECK_KEYS).size).toBe(ALL_CHECK_KEYS.length);
    expect(missingChecks(new Set(ALL_CHECK_KEYS))).toEqual([]);
    const m = missingChecks(new Set(ALL_CHECK_KEYS.filter((k) => k !== 'provizia_uhradena')));
    expect(m).toEqual([{ n: 7, title: 'Obchod uzavretý', missing: ['Provízia uhradená'] }]);
    expect(stepStateClosed(7, 7, true)).toBe('vyplnene');
    expect(stepStateClosed(7, 7, false)).toBe('na_rade');
  });
});
