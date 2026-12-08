import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOC_LABEL, docLabel, isSettable, sortOverview, summarize } from '../lib/crm/documents';

describe('kontrola dokladov', () => {
  it('súhrn počíta len povinné doklady; nepotrebný sa počíta ako vybavený', () => {
    const s = summarize([
      { requirement: 'povinna', status: 'prijaty' },
      { requirement: 'povinna', status: 'skontrolovany' },
      { requirement: 'povinna', status: 'nepotrebny' },
      { requirement: 'povinna', status: null },
      { requirement: 'odporucana', status: null },
    ]);
    expect(s).toEqual({ required: 4, done: 3, checked: 1, missing: 1, complete: false });
    expect(summarize([{ requirement: 'odporucana', status: null }]).complete).toBe(true);
    expect(summarize([]).complete).toBe(true);
  });
  it('názov: známy kód, potom názov šablóny, potom upravený kód', () => {
    expect(docLabel('aml-dotaznik-makler')).toBe('AML dotazník');
    expect(docLabel('nieco-nove', 'Názov zo šablóny')).toBe('Názov zo šablóny');
    expect(docLabel('nieco-nove', null)).toBe('Nieco nove');
  });
  it('každý kód z východiskových pravidiel má názov', () => {
    const sql = readFileSync('supabase/seed/document_rules_default.sql', 'utf8');
    const codes = [...sql.matchAll(/^\s*\('([a-z0-9-]+)',\s+'(?:povinna|odporucana)',.*'nabor'\)/gm)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(10);
    for (const c of codes) expect(DOC_LABEL[c], c).toBeTruthy();
  });
  it('prehľad: najprv najviac chýbajúcich, pri rovnosti starší nábor', () => {
    const rows = [
      { required: 3, done: 3, created_at: '2026-11-01T00:00:00Z', id: 'a' },
      { required: 3, done: 1, created_at: '2026-12-01T00:00:00Z', id: 'b' },
      { required: 3, done: 1, created_at: '2026-11-15T00:00:00Z', id: 'c' },
      { required: 3, done: 0, created_at: '2026-12-05T00:00:00Z', id: 'd' },
    ];
    expect(sortOverview(rows).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a']);
  });
  it('formulár smie nastaviť len prijatý, nepotrebný alebo chýba', () => {
    expect(isSettable('prijaty')).toBe(true);
    expect(isSettable('chyba')).toBe(true);
    expect(isSettable('skontrolovany')).toBe(false);
    expect(isSettable('')).toBe(false);
  });
});
