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

import { nameDayFor } from '@/lib/crm/name-days';
describe('kalendár mien', () => {
  it('dni zo starého CRM a sviatky', () => {
    expect(nameDayFor('2026-12-23')).toBe('Nadežda');
    expect(nameDayFor('2026-12-24')).toBe('Adam a Eva');
    expect(nameDayFor('2026-01-14')).toBe('Radovan');
    expect(nameDayFor('2028-02-29')).toBe('Radomír');
    expect(nameDayFor('2026-12-25')).toBeNull();
    expect(nameDayFor('2026-02-30')).toBeNull();
  });
});

import { initials, parseRankingKey, ratioText } from '@/lib/crm/ranking';
describe('rebríček', () => {
  it('záložka, ratio a iniciály', () => {
    expect(parseRankingKey('netto')).toBe('netto');
    expect(parseRankingKey('x')).toBe('nabrate');
    expect(ratioText(0)).toBe('0%');
    expect(ratioText('0.3333')).toBe('33%');
    expect(initials('Radovan Vaník')).toBe('RV');
  });
  it('databáza vracia makléra len jeho riadok', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync('supabase/migrations/0067_dashboard_crm2.sql', 'utf8');
    expect(sql).toContain('where app_is_admin() or r.sid = auth.uid()');
    expect(sql).toContain("not in ('broker', 'admin')");
  });
});

describe('polovičný obchod pri spolupráci', () => {
  it('postup a veta s desatinným počtom', () => {
    const s = { deals: 1.5, level_name: 'Junior maklér', level_min: 0, next_name: 'Maklér', next_min: 3, level_coef: null, next_coef: null };
    expect(careerProgress(s)?.done).toBe(1.5);
    expect(careerFooter(s)).toBe('Na postup do vyššej pozície ti chýba ešte 1,5 úspešného obchodu. Držíme palce!');
  });
});

import { levelShareInfo } from '@/lib/crm/commission';
describe('podiel provízie podľa úrovne na stránke Provízie', () => {
  const c = { deals: 1.5, level_name: 'Junior maklér', next_name: 'Maklér', next_min: 3, level_coef: 0.4, next_coef: 0.45 };
  it('úroveň, ručné percento a staré pásmo', () => {
    expect(levelShareInfo(c, null, 0.6)).toMatchObject({ share: 0.4, source: 'level' });
    expect(levelShareInfo(c, null, 0.6).hint).toBe('Úroveň Junior maklér. Do úrovne Maklér (45 %) chýba 1,5 obchodu');
    expect(levelShareInfo(c, 55, 0.6)).toMatchObject({ share: 0.55, source: 'manual' });
    expect(levelShareInfo({ ...c, level_coef: null }, null, 0.6)).toMatchObject({ share: 0.6, source: 'band' });
    expect(levelShareInfo({ ...c, level_coef: 0.99, next_name: null, next_min: null }, null, 0.6).share).toBe(0.7);
  });
});
