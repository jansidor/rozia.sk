import { describe, expect, it } from 'vitest';
import { filterTransactions, parseTransactionFilters, transactionsHref, type TransactionRow } from '../lib/crm/transactions';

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

describe('zoznam Transakcie: filtrovanie výsledku list_transactions', () => {
  const row = (o: Partial<TransactionRow>): TransactionRow => ({
    id: 'x', typ: 'Predaj · Byt', transaction: 'predaj', title: 'Byt Hrabovo', address: 'Hrabovo 1', brokerId: 'b1', brokerName: 'Eva', branchId: 'br1',
    closedAt: null, salePrice: null, gross: null, share: null, net: null, booked: false, ...o,
  });
  const rows = [row({ id: '1' }), row({ id: '2', transaction: 'prenajom', brokerId: 'b2', title: 'Dom Klačno', address: null, branchId: 'br2' })];
  it('filtruje typ, makléra, pobočku a hľadanie bez ohľadu na veľkosť písmen', () => {
    const none = { typ: '' as const, makler: '', pobocka: '', q: '' };
    expect(filterTransactions(rows, none)).toHaveLength(2);
    expect(filterTransactions(rows, { ...none, typ: 'prenajom' }).map((r) => r.id)).toEqual(['2']);
    expect(filterTransactions(rows, { ...none, makler: 'b1' }).map((r) => r.id)).toEqual(['1']);
    expect(filterTransactions(rows, { ...none, pobocka: 'br2' }).map((r) => r.id)).toEqual(['2']);
    expect(filterTransactions(rows, { ...none, q: 'klačno' }).map((r) => r.id)).toEqual(['2']);
  });
});
