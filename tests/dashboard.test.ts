import { describe, expect, it } from 'vitest';
import { careerFooter, euroText, nameDayLine, nearLevelLine, previousMonthRange } from '@/lib/crm/dashboard';
import { careerProgress, coefText, parseCoefficient } from '@/lib/crm/career';

const junior = { deals: 1, level_name: 'Junior maklér', level_min: 0, next_name: 'Maklér', next_min: 3, level_coef: 0.4, next_coef: 0.45 };

describe('prehľad podľa starého CRM', () => {
  it('minulý mesiac vrátane januára', () => {
    expect(previousMonthRange('2026-12-23')).toEqual({ from: '2026-11-01', to: '2026-12-01' });
    expect(previousMonthRange('2027-01-05')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
  });
  it('suma po slovensky', () => {
    expect(euroText(0)).toBe('0,00 €');
    expect(euroText(1234.5)).toMatch(/1\s?234,50 €/);
  });
  it('pozícia na dosah a veta o chýbajúcich obchodoch', () => {
    expect(nearLevelLine(junior)).toBe('Pozícia „Maklér“ je na dosah!');
    expect(nearLevelLine({ ...junior, deals: 0, next_min: 10 })).toBeNull();
    expect(nearLevelLine(null)).toBeNull();
    expect(careerFooter(junior)).toBe('Na postup do vyššej pozície ti chýbajú ešte 2 úspešné obchody. Držíme palce!');
    expect(careerFooter({ ...junior, deals: 2 })).toContain('chýba ešte 1 úspešný obchod');
    expect(careerFooter({ ...junior, next_name: null, next_min: null })).toBeNull();
  });
  it('postup v pruhu', () => {
    expect(careerProgress(junior)).toEqual({ done: 1, need: 3, left: 2, ratio: 1 / 3 });
    expect(careerProgress({ ...junior, next_min: null })).toBeNull();
    expect(careerProgress({ deals: 5, level_name: 'A', level_min: 3, next_name: 'B', next_min: 8, level_coef: null, next_coef: null })?.ratio).toBeCloseTo(0.4);
  });
  it('koeficient', () => {
    expect(parseCoefficient('0,45')).toBe(0.45);
    expect(parseCoefficient('')).toBeNull();
    expect(parseCoefficient('1.5')).toBeUndefined();
    expect(parseCoefficient('0')).toBeUndefined();
    expect(coefText(0.4)).toBe('0.4');
    expect(coefText(null)).toBe('–');
  });
  it('meniny', () => {
    expect(nameDayLine(null, null)).toBeNull();
    expect(nameDayLine('Nadežda', 'Adam')).toEqual({ today: 'Nadežda', tomorrow: 'Adam' });
  });
});
