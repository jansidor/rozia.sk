import { describe, expect, it } from 'vitest';
import { caseLabel, grossAfterRecalc, parseCaseForm } from '../lib/crm/case';

describe('obchodný prípad', () => {
  it('číslo prípadu má štyri číslice', () => {
    expect(caseLabel(157)).toBe('R0157');
    expect(caseLabel(1)).toBe('R0001');
    expect(caseLabel(null)).toBe('–');
  });
  it('prepočet odmeny: spolupráca a tipérstvo', () => {
    expect(grossAfterRecalc(5000, false, 100, false, 0)).toBe(5000);
    expect(grossAfterRecalc(5000, true, 50, false, 0)).toBe(2500);
    expect(grossAfterRecalc(5000, true, 50, true, 10)).toBe(2250);
    expect(grossAfterRecalc(null, true, 50, true, 10)).toBeNull();
  });
  it('formulár: vypnuté prepínače nulujú hodnoty, chyby sú po slovensky', () => {
    expect(parseCaseForm({ cooperation: '', share: '40', tip: '', tip_pct: '5' })).toEqual({ ok: true, cooperation: false, share: 100, tip: false, tipPct: 0 });
    expect(parseCaseForm({ cooperation: '1', share: '40,5', tip: '1', tip_pct: '10' })).toEqual({ ok: true, cooperation: true, share: 40.5, tip: true, tipPct: 10 });
    expect(parseCaseForm({ cooperation: '1', share: '0', tip: '', tip_pct: '' })).toMatchObject({ ok: false });
    expect(parseCaseForm({ cooperation: '', share: 'abc', tip: '', tip_pct: '' })).toMatchObject({ ok: false });
    expect(parseCaseForm({ cooperation: '', share: '', tip: '1', tip_pct: '120' })).toMatchObject({ ok: false });
  });
});
