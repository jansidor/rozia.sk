import { describe, expect, it } from 'vitest';
import { normPropertyType, ruleMatches, suggestFor, type RuleRow, type TemplateInfo } from '@/lib/crm/doc-rules';

const rule = (code: string, requirement: string, when_cond: unknown, position = 0, extra: Partial<RuleRow> = {}): RuleRow => ({ template_code: code, requirement, when_cond, position, active: true, stage: 'nabor', ...extra });
const tpl = (code: string, title: string, family: string | null = null, version = 1): TemplateInfo => ({ code, family, title, version });

describe('doc-rules', () => {
  it('normalizuje typ nehnuteľnosti ako databáza', () => {
    expect(normPropertyType('Dom')).toBe('domy');
    expect(normPropertyType('byt')).toBe('byty');
    expect(normPropertyType('')).toBeNull();
  });
  it('pravidlo zodpovedá hodnote aj poľu, neznámy kľúč nie', () => {
    expect(ruleMatches({ property_type: 'domy', transaction: 'predaj' }, 'domy', 'predaj')).toBe(true);
    expect(ruleMatches({ property_type: ['byty', 'domy'] }, 'domy', 'prenajom')).toBe(true);
    expect(ruleMatches({ property_type: 'byty' }, 'domy', 'predaj')).toBe(false);
    expect(ruleMatches({ nieco: 'x' }, 'domy', 'predaj')).toBe(false);
    expect(ruleMatches({}, 'domy', 'predaj')).toBe(true);
  });
  it('spáruje podľa kódu aj rodiny, povinná vyhrá, chýbajúca šablóna sa označí', () => {
    const rules = [rule('zmluva', 'povinna', { transaction: 'predaj' }, 1), rule('pnz', 'odporucana', {}, 5), rule('pnz', 'povinna', {}, 9), rule('chyba', 'odporucana', {}, 7), rule('stary', 'povinna', {}, 0, { active: false }), rule('ine', 'povinna', {}, 0, { stage: 'obchod' })];
    const out = suggestFor(rules, [tpl('zmluva-a', 'Zmluva A', 'zmluva'), tpl('zmluva-b', 'Zmluva B', 'zmluva'), tpl('pnz', 'PNZ')], 'domy', 'predaj');
    expect(out.map((d) => [d.code, d.requirement, d.missing])).toEqual([
      ['zmluva-a', 'povinna', false], ['zmluva-b', 'povinna', false], ['pnz', 'povinna', false], ['chyba', 'odporucana', true],
    ]);
  });
});
