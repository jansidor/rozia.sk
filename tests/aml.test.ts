import { describe, expect, it } from 'vitest';
import { amlState, isDecision, isMethod, isParty, isRisk, sortAml, type AmlOverviewRow } from '../lib/crm/aml';

const row = (o: Partial<AmlOverviewRow>): AmlOverviewRow => ({
  mandate_id: 'x', title: 'T', broker_id: 'b', deal_step: 1, created_at: '2026-12-01', sellers: 0, buyers: 0, approved: 0, pending: 0, rejected: 0, high_risk: 0, ...o,
});

describe('AML / KYC', () => {
  it('stav náboru', () => {
    expect(amlState(row({}))).toBe('chyba');
    expect(amlState(row({ buyers: 1, approved: 1 }))).toBe('chyba');
    expect(amlState(row({ sellers: 1, pending: 1 }))).toBe('caka');
    expect(amlState(row({ sellers: 1, approved: 1, rejected: 1, pending: 1 }))).toBe('zamietnuty');
    expect(amlState(row({ sellers: 1, approved: 1 }))).toBe('ok');
  });
  it('poradie: zamietnuté, chýbajúce, čakajúce, v poriadku', () => {
    const rows = [
      row({ mandate_id: 'ok', sellers: 1, approved: 1 }),
      row({ mandate_id: 'caka', sellers: 1, pending: 1 }),
      row({ mandate_id: 'chyba' }),
      row({ mandate_id: 'zam', sellers: 1, rejected: 1 }),
    ];
    expect(sortAml(rows).map((r) => r.mandate_id)).toEqual(['zam', 'chyba', 'caka', 'ok']);
  });
  it('overenie hodnôt formulára', () => {
    expect(isParty('predavajuci') && isParty('kupujuci')).toBe(true);
    expect(isParty('toString')).toBe(false);
    expect(isMethod('video')).toBe(true);
    expect(isMethod('x')).toBe(false);
    expect(isRisk('vysoky')).toBe(true);
    expect(isRisk('constructor')).toBe(false);
    expect(isDecision('schvaleny')).toBe(true);
    expect(isDecision('')).toBe(false);
  });
});
