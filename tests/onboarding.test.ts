import { describe, expect, it } from 'vitest';
import { showStart, startSteps } from '../lib/crm/onboarding';

describe('Začíname na Prehľade', () => {
  it('nový maklér má tri nesplnené kroky', () => {
    const s = startSteps({ clients: 0, mandates: 0, tasks: 0 });
    expect(s.map((x) => x.done)).toEqual([false, false, false]);
    expect(showStart(s, false)).toBe(true);
  });
  it('krok sa odškrtne podľa údajov', () => {
    expect(startSteps({ clients: 12, mandates: 0, tasks: 1 }).map((x) => x.done)).toEqual([true, false, true]);
  });
  it('po splnení všetkého alebo po skrytí sa nezobrazí', () => {
    expect(showStart(startSteps({ clients: 1, mandates: 1, tasks: 1 }), false)).toBe(false);
    expect(showStart(startSteps({ clients: 0, mandates: 0, tasks: 0 }), true)).toBe(false);
  });
});
