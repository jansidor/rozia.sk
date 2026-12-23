import { describe, expect, it } from 'vitest';
import { careerSentence, parseMinDeals } from '@/lib/crm/career';

describe('kariérny stav', () => {
  it('veta s úrovňou a ďalšou hranicou', () => {
    expect(careerSentence({ deals: 10, level_name: 'Bronz', level_min: 0, next_name: 'Striebro', next_min: 12 })).toBe('Úroveň Bronz (10 uzavretých obchodov, do úrovne Striebro chýba 2 obchody).');
    expect(careerSentence({ deals: 30, level_name: 'Zlato', level_min: 25, next_name: null, next_min: null })).toBe('Úroveň Zlato (30 uzavretých obchodov, najvyššia úroveň).');
  });
  it('bez úrovní a pri chybe', () => {
    expect(careerSentence({ deals: 1, level_name: null, level_min: null, next_name: null, next_min: null })).toBe('1 uzavretý obchod. Kariérne úrovne zatiaľ nie sú nastavené.');
    expect(careerSentence(null)).toContain('nepodarilo');
  });
  it('hranica z formulára', () => {
    expect(parseMinDeals(' 12 ')).toBe(12);
    expect(parseMinDeals('-1')).toBeUndefined();
    expect(parseMinDeals('100001')).toBeUndefined();
    expect(parseMinDeals('')).toBeUndefined();
  });
});
