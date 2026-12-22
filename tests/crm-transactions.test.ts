import { describe, expect, it } from 'vitest';
import { parseTransactionFilters, transactionsHref } from '../lib/crm/transactions';

describe('zoznam Transakcie: filtre', () => {
  it('predvolene 10 záznamov na prvej strane a čistá adresa', () => {
    const f = parseTransactionFilters({});
    expect(f).toEqual({ typ: '', makler: '', pobocka: '', q: '', n: 10, p: 1 });
    expect(transactionsHref(f)).toBe('/crm/transakcie/');
  });
  it('neplatné hodnoty padnú na predvolené, id musí byť UUID', () => {
    const f = parseTransactionFilters({ typ: 'x', makler: 'nie-uuid', n: '7', p: '-1' });
    expect(f).toMatchObject({ typ: '', makler: '', n: 10, p: 1 });
  });
  it('platné hodnoty idú do adresy, aj pre export', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const f = parseTransactionFilters({ typ: 'prenajom', makler: id, n: '25', p: '2', q: 'Klačno' });
    expect(transactionsHref(f)).toBe(`/crm/transakcie/?typ=prenajom&makler=${id}&q=Kla%C4%8Dno&n=25&p=2`);
    expect(transactionsHref(f, { n: 10, p: 1 }, '/crm/transakcie/csv/')).toBe(`/crm/transakcie/csv/?typ=prenajom&makler=${id}&q=Kla%C4%8Dno`);
  });
});
